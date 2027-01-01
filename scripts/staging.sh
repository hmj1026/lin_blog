#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd)
dir=$HOME/.config/lin-blog
config=$dir/staging.env
project=lin_blog_staging
db=blog_staging_db
tag=${2:-unused}
tmp=
trap 'if [[ -n "$tmp" ]]; then rm -f "$tmp"; fi' EXIT
trap 'exit 1' INT TERM HUP

fail() { echo "$1" >&2; exit 1; }
init() {
  if [[ ! -e $config && ! -L $config ]]; then
    tmp=$(mktemp "$dir/init.XXXXXXXX")
    for name in STAGING_PASSWORD NEXTAUTH_SECRET CRON_SECRET ADMIN_PASSWORD; do
      secret=$(openssl rand -hex 32)
      [[ $secret =~ ^[0-9a-f]{64}$ ]] || fail "產生密鑰失敗"
      printf '%s=%s\n' "$name" "$secret" >> "$tmp"
    done
    ln "$tmp" "$config"
  else
    echo "已存在，保留原設定。"
  fi
  echo "自行查看測試管理者密碼請執行 grep '^ADMIN_PASSWORD=' ~/.config/lin-blog/staging.env"
}

compose() {
  # 清除正式站可能匯出的同名變數，明確指定設定檔。
  env -i HOME="$HOME" PATH="$PATH" STAGING_TAG="$tag" \
    docker-compose --env-file "$config" -p "$project" -f "$root/docker-compose.staging.yml" "$@"
}

resources() {
  local mem swap disk path
  mem=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
  swap=$(awk '/^SwapFree:/ {print $2}' /proc/meminfo)
  [[ $mem =~ ^[0-9]+$ && $mem -ge 256000 ]] || fail "可用記憶體須至少 250 MB"
  [[ $swap =~ ^[0-9]+$ && $swap -ge 1048576 ]] || fail "可用交換空間須至少 1 GB"
  for path in /var/lib/docker "$HOME"; do
    disk=$(df -Pk "$path" | awk 'NR==2 {print $4}')
    [[ $disk =~ ^[0-9]+$ && $disk -ge 3145728 ]] || fail "$path 所在磁碟須至少剩 3 GB"
  done
}

healthy() {
  local state attempt
  for attempt in {1..60}; do
    state=$(docker inspect -f '{{.State.Health.Status}}' "$1")
    case $state in
      healthy) return ;;
      starting) sleep 3 ;;
      *) break ;;
    esac
  done
  fail "$1 未通過健康檢查"
}

# 所有資料庫操作（含會連線的應用程式）共用這個入口。
target() {
  local identity
  identity=$(docker inspect -f '{{.Name}} {{index .Config.Labels "com.docker.compose.project"}} {{index .Config.Labels "com.docker.compose.service"}}' "$db")
  [[ $db == blog_staging_db && $project == lin_blog_staging &&
     $identity == '/blog_staging_db lin_blog_staging db' &&
     $(docker exec "$db" printenv POSTGRES_DB) == lin_blog_staging ]] || fail "測試資料庫目標不符"
  case $1 in
    check) return 0 ;;
    reset)
      docker exec "$db" dropdb -U staging --if-exists lin_blog_staging
      docker exec "$db" createdb -U staging lin_blog_staging ;;
    sql)
      shift
      docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U staging -d lin_blog_staging "$@" ;;
    restore)
      docker exec -i "$db" pg_restore --exit-on-error --no-owner --no-acl --section="$2" -U staging -d lin_blog_staging < "$tmp" ;;
    run) shift; compose run --rm --no-deps -T "$@" ;;
    launch) compose up -d --no-deps app ;;
    *) fail "未知的資料庫操作" ;;
  esac
}

# 對應 Prisma 模型；訂閱表在資料庫沿用 Subscriber。歷史快照與草稿也可能包含聯絡設定。
copied=(
  _prisma_migrations Role Permission RolePermission PermissionVersion SlugHistory Post Industry
  Category SiteAppearance SiteSetting Tag Upload SitePage InquiryType _PostCategories _PostTags
  Tool ToolSlugHistory
)
excluded=(
  User AuditEvent ContentRevision PageDraft PostDraft ToolDraft PostVersion PostViewEvent Subscriber
  NewsletterDeliveryJob NewsletterQuotaPeriod NewsletterWorkerState NewsletterBackfillPreview
  NewsletterBackfillPreviewMember NewsletterBackfillBatch ContactInquiry InquiryRetentionState
)

rebuild() {
  local table known unknown
  local args=() dump=()
  printf -v known "'%s'," "${copied[@]}" "${excluded[@]}"
  unknown=$(docker exec blog_db sh -c 'exec psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' sh \
    "SELECT quote_ident(tablename) FROM pg_catalog.pg_tables WHERE schemaname='public' AND tablename NOT IN (${known%,}) ORDER BY tablename")
  [[ -z $unknown ]] || fail "正式庫有未分類的資料表：$unknown"

  docker exec blog_db sh -c 'command -v nice' >/dev/null || fail "容器缺少 nice"
  if docker exec blog_db sh -c 'command -v timeout' >/dev/null; then
    dump=(docker exec blog_db timeout 300)
  else
    dump=(timeout 300 docker exec blog_db)
  fi
  for table in "${excluded[@]}"; do args+=("--exclude-table-data=public.\"$table\""); done
  tmp=$(mktemp "$dir/dump.XXXXXXXX")
  "${dump[@]}" nice -n 19 sh -c 'exec pg_dump -Fc -Z 1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh "${args[@]}" > "$tmp" 2>/dev/null || fail "正式站資料匯出失敗"
  target reset
  target restore pre-data 2>/dev/null || fail "測試庫結構還原失敗"
  target restore data 2>/dev/null || fail "測試庫資料還原失敗"
  # 加回外鍵前，只依文章引用的識別碼建立停用帳號。
  target sql 2>/dev/null <<'SQL' || fail "測試帳號或設定去識別化失敗"
INSERT INTO "User" (id,email,password,"roleId","deletedAt","createdAt","updatedAt")
SELECT DISTINCT "authorId", 'disabled-' || md5("authorId") || '@example.invalid', '!',
       (SELECT id FROM "Role" WHERE key='READER' AND "deletedAt" IS NULL), now(),now(),now()
FROM "Post" WHERE "authorId" IS NOT NULL;
UPDATE "SiteSetting" SET "inquiryNotifyEmail"=NULL, "contactEmail"=NULL, "authorName"=NULL,
  "newsletterEmailEnabled"=false, "inquiryNotifyEnabled"=false;
UPDATE "Upload" SET "sourceStorageKey"=NULL, "sourceMimeType"=NULL;
SQL
  target restore post-data 2>/dev/null || fail "測試庫索引或外鍵還原失敗"
  rm -f "$tmp"
  tmp=
}

verify() {
  local table count names missing=
  # 正式站尚未部署新版時沒有新增的表；遷移後每張表都必須存在
  if [[ ${1:-} == before-migrate ]]; then
    printf -v names "'%s'," "${excluded[@]}"
    missing=$(target sql -c "SELECT name FROM unnest(ARRAY[${names%,}]) name WHERE to_regclass(format('public.%I', name)) IS NULL")
  fi
  for table in "${excluded[@]}"; do
    [[ $table != User ]] || continue
    [[ $'\n'$missing$'\n' != *$'\n'$table$'\n'* ]] || continue
    count=$(target sql -c "SELECT count(*) FROM \"$table\"")
    [[ $count == 0 ]] || fail "$table 個資核對失敗"
  done
  count=$(target sql <<'SQL'
SELECT count(*) FROM "User" WHERE "deletedAt" IS NULL OR name IS NOT NULL
 OR email IS DISTINCT FROM 'disabled-' || md5(id) || '@example.invalid'
 OR password IS DISTINCT FROM '!' OR "sessionsValidFrom" IS NOT NULL;
SQL
)
  [[ $count == 0 ]] || fail "User 帳號核對失敗"
  count=$(target sql <<'SQL'
SELECT count(*) FROM "SiteSetting" WHERE "inquiryNotifyEmail" IS NOT NULL
 OR "contactEmail" IS NOT NULL OR "authorName" IS NOT NULL
 OR "newsletterEmailEnabled" IS NOT FALSE OR "inquiryNotifyEnabled" IS NOT FALSE;
SQL
)
  [[ $count == 0 ]] || fail "SiteSetting 個資核對失敗"
  echo "個資表與真實帳號核對完成，均為零筆。"
}

images() {
  target run --user 0 app sh -ec 'rm -rf /app/storage/uploads && chown 1001:1001 /app/storage'
  target sql -c "SELECT json_build_array(id,\"storageKey\") FROM \"Upload\" WHERE visibility='PUBLIC' AND \"deletedAt\" IS NULL AND \"mimeType\" LIKE 'image/%'" |
    target run app node --input-type=module -e '
      import {createInterface} from "node:readline";
      import {mkdir,writeFile} from "node:fs/promises";
      await mkdir("/app/storage/uploads");
      for await (const line of createInterface({input:process.stdin})) {
        const [id,key]=JSON.parse(line);
        if (!/^[\w-]+$/.test(id) || !/^uploads\/[\w-]+\.[\w-]+$/.test(key)) throw Error("圖片路徑異常");
        const r=await fetch("https://nx.linstar.win/api/files/"+id,{redirect:"error",signal:AbortSignal.timeout(30000)});
        if (!r.ok || !r.headers.get("content-type")?.startsWith("image/")) throw Error("圖片下載失敗");
        await writeFile("/app/storage/"+key,r.body,{flag:"wx"});
      }'
}

boot() {
  [[ $# == 2 && $tag =~ ^staging-[0-9a-f]{40}$ ]] || fail "請指定 staging- 加上 40 位小寫十六進位提交 SHA。正式版映像的同源檢查會阻擋測試站後台寫入。"
  resources
  compose pull app
  resources
  compose stop app
  compose rm -f app
  compose up -d db
  healthy "$db"
  target check
  if [[ $1 == refresh ]]; then
    echo "正在重建測試資料庫，失敗時請重新執行 refresh。"
    rebuild
    verify before-migrate
  else
    [[ $(target sql -c "SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname=current_database()") == verified ]] || fail "請先完成 refresh"
  fi
  target run app node node_modules/prisma/build/index.js migrate deploy >/dev/null 2>&1 || fail "資料庫遷移失敗"
  if [[ $1 == refresh ]]; then
    verify
    password=$(sed -n 's/^ADMIN_PASSWORD=//p' "$config")
    [[ $password =~ ^[0-9a-f]{64}$ ]] || fail "管理者密碼格式錯誤"
    printf '%s\n' "$password" | target run app sh -ec 'read -r ADMIN_PASSWORD; export ADMIN_PASSWORD; exec node scripts/create-user.js --email=admin@example.invalid --role=ADMIN' >/dev/null 2>&1 || fail "建立管理者失敗"
    admin=$(target sql <<'SQL'
SELECT count(*) FROM "User" u JOIN "Role" r ON u."roleId"=r.id
WHERE u."deletedAt" IS NULL AND r."deletedAt" IS NULL AND r.key='ADMIN'
 AND u.email='admin@example.invalid';
SQL
)
    [[ $admin == 1 ]] || fail "測試管理者核對失敗"
    echo "正在複製公開圖片"
    images
    target sql -c "COMMENT ON DATABASE lin_blog_staging IS 'verified'"
  fi
  resources
  target launch
  healthy blog_staging_app
  echo "測試站已就緒"
}

mkdir -p "$dir"
chmod 700 "$dir"
exec 9>"$dir/lock"
flock -n 9 || fail "已有測試環境操作進行中"
rm -f "$dir"/dump.* "$dir"/init.*
case ${1:-} in
  init) init ;;
  refresh|start) boot "$@" ;;
  stop) compose stop ;;
  status) compose ps ;;
  destroy)
    read -r -p "輸入 lin_blog_staging 確認移除測試容器與磁碟區：" answer
    [[ $answer == lin_blog_staging ]] || fail "未確認，取消移除"
    compose down -v ;;
  *) fail "用法：staging.sh init | refresh <版本> | start <版本> | stop | status | destroy" ;;
esac
