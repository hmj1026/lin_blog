// @vitest-environment node
import { execFile } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const tag = "staging-" + "abcdef0123".repeat(4);
const script = path.resolve("../scripts/staging.sh");
// 每次重建會呼叫上百次，因此不另外啟動 env 與 basename
const stub = `#!/bin/bash
call="\${0##*/} $*"
echo "$call" >> "$HOME/calls"
case "$call" in
  awk*MemAvailable*) echo "\${MEM:-300000}" ;;
  awk*SwapFree*) echo "\${SWAP:-1048576}" ;;
  awk*) exec /usr/bin/awk "$@" ;;
  df*) printf '標題\\n磁碟 0 0 %s\\n' "\${DISK:-4000000}" ;;
  *pg_catalog.pg_tables*) echo "$UNKNOWN" ;;
  *"State.Health.Status"*) echo healthy ;;
  *"com.docker.compose.project"*) echo "\${IDENTITY:-/blog_staging_db lin_blog_staging db}" ;;
  *"printenv POSTGRES_DB") echo "\${DBNAME:-lin_blog_staging}" ;;
  *"pg_restore"*) cat >/dev/null; [[ -z "$RESTORE_ERROR" ]] ;;
  *"psql "*)
    if [[ "$call" != *" -c "* ]]; then call=$(cat); fi
    case "$call" in
      *"JOIN "*"Role"*) echo 1 ;;
      *to_regclass*) echo "$MISSING" ;;
      *count*"$MISSING"*)
        # 查詢不存在的表會失敗；遷移後才有新表
        if [[ -z "$MISSING" ]]; then if [[ -n "$DIRTY" && "$call" == *"$DIRTY"* ]]; then echo 1; else echo 0; fi
        elif [[ -z "$NOT_MIGRATED" ]] && grep -q "migrate deploy" "$HOME/calls"; then echo 0
        else exit 1; fi ;;
      *count*) if [[ -n "$DIRTY" && "$call" == *"$DIRTY"* ]]; then echo 1; else echo 0; fi ;;
      *shobj_description*) echo "$READY" ;;
    esac ;;
  *"create-user.js"*|*"--input-type=module"*) cat >/dev/null ;;
esac
`;

// 每項都實際執行腳本並啟動多個程序，因此同時執行；閒置時最久約 3 秒，電腦忙碌時會超過預設的 5 秒
describe.concurrent("測試環境操作", { timeout: 20_000 }, () => {
  let root: string;
  let bin: string;
  let initialized: string;

  /** 在指定的家目錄執行腳本；記錄檔會累積同一個家目錄的所有呼叫。 */
  function execute(home: string, args: string, env: Record<string, string | undefined> = {}, input = "") {
    return new Promise<{ status: number | null; output: string; log: string }>((resolve) => {
      const child = execFile("bash", [script, ...args.split(" ")], {
        encoding: "utf8", cwd: home,
        env: { NODE_ENV: "test", HOME: home, PATH: bin + ":" + process.env.PATH, ...env },
      }, (error, stdout, stderr) => resolve({
        // 無法啟動或被中止時沒有結束代碼，以 null 表示，不當成成功
        status: error ? (typeof error.code === "number" ? error.code : null) : 0,
        output: stdout + stderr,
        log: readFileSync(path.join(home, "calls"), "utf8"),
      }));
      // 腳本可能沒讀輸入就結束
      child.stdin!.on("error", () => {});
      child.stdin!.end(input);
    });
  }
  const newHome = () => mkdtempSync(path.join(root, "home-"));
  /** 每項使用自己的家目錄，內容是剛完成 init 的狀態。 */
  function setup() {
    const home = newHome();
    cpSync(initialized, home, { recursive: true });
    return { home, run: (args: string, env?: Record<string, string | undefined>, input?: string) => execute(home, args, env, input) };
  }

  beforeAll(async () => {
    root = mkdtempSync(path.join(tmpdir(), "lin-staging-"));
    bin = path.join(root, "bin");
    mkdirSync(bin);
    for (const command of ["docker", "docker-compose", "awk", "df", "flock"]) {
      writeFileSync(path.join(bin, command), stub, { mode: 0o755 });
    }
    initialized = newHome();
    expect((await execute(initialized, "init")).status).toBe(0);
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("設定只供本人讀寫，重跑保留原值，輸出與命令列不含密鑰", async () => {
    const home = newHome();
    const run = (args: string) => execute(home, args);
    const first = await run("init");
    expect(first.status).toBe(0);
    const file = path.join(home, ".config/lin-blog/staging.env");
    const contents = readFileSync(file, "utf8");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    const init = await run("init");
    expect(readFileSync(file, "utf8")).toBe(contents);
    const refresh = await run(`refresh ${tag}`);
    expect(refresh.status, refresh.output).toBe(0);
    for (const secret of contents.match(/[a-f0-9]{64}/g)!) {
      expect(first.output + init.output + refresh.output + refresh.log).not.toContain(secret);
    }
    const prod = refresh.log.split("\n").filter(line => line.includes(" blog_db "));
    expect(contents).not.toContain("RECAPTCHA");
    expect(refresh.log).not.toContain("blog_app");
    expect(prod[0]).toContain("SELECT quote_ident(tablename) FROM pg_catalog.pg_tables");
    expect(prod[0]).toContain("'Subscriber'");
    expect(prod[0]).toContain("'_prisma_migrations'");
    expect(prod.at(-1)).toContain("docker exec blog_db timeout 300 nice -n 19 sh -c exec pg_dump -Fc -Z 1 ");
    expect(prod.at(-1)).toContain('--exclude-table-data=public."Subscriber"');
    expect(refresh.log).toMatch(/MemAvailable[\s\S]*pull app[\s\S]*MemAvailable[\s\S]*migrate deploy[\s\S]*MemAvailable[\s\S]*up -d --no-deps app/);
    for (const disk of [home, "/var/lib/docker"]) {
      expect(refresh.log.split("df -Pk " + disk)).toHaveLength(4);
    }
  });

  it("正式站還沒有新表時可以重建，草稿內容不匯出", async () => {
    const { run } = setup();
    const result = await run(`refresh ${tag}`, { MISSING: "PostDraft" });
    expect(result.status, result.output).toBe(0);
    expect(result.log).toContain('--exclude-table-data=public."PostDraft"');
  });

  it("遷移後仍缺少排除的表就中止", async () => {
    const { run } = setup();
    const result = await run(`refresh ${tag}`, { MISSING: "PostDraft", NOT_MIGRATED: "1" });
    expect(result.status).not.toBe(0);
    expect(result.log).toContain("migrate deploy");
    expect(result.log).not.toContain("up -d --no-deps app");
  });

  it("未分類的表會列名並阻止匯出與重建", async () => {
    const { run } = setup();
    const result = await run(`refresh ${tag}`, { UNKNOWN: "NewTable\nAnotherTable" });
    expect(result.status).toBe(1);
    expect(result.output).toContain("NewTable\nAnotherTable");
    expect(result.log).not.toMatch(/pg_dump|dropdb/);
  });

  it("取得鎖後清除中斷留下的暫存檔", async () => {
    const { home, run } = setup();
    const dir = path.join(home, ".config/lin-blog");
    for (const file of ["dump.old", "init.old"]) writeFileSync(path.join(dir, file), "");
    expect((await run("status")).status).toBe(0);
    expect(readdirSync(dir).sort()).toEqual(["lock", "staging.env"]);
  });

  it.each([
    { IDENTITY: "/blog_db lin_blog_staging db" },
    { IDENTITY: "/blog_staging_db lin_blog db" },
    { DBNAME: "lin_blog" },
    { SWAP: "1048575" },
    { MEM: "255999" },
    { DISK: "3145727" },
  ])("拒絕錯誤目標或不足的資源 %j", async env => {
    const { run } = setup();
    const result = await run(`refresh ${tag}`, env);
    expect(result.status).not.toBe(0);
    expect(result.log).not.toMatch(/dropdb|pg_restore|up -d --no-deps app/);
    if ("MEM" in env || "DISK" in env) expect(result.log).not.toContain("docker-compose");
  });

  it.each(["Subscriber", "User", "SiteSetting", "ContactInquiry", "NewsletterDeliveryJob"])(
    "%s 核對失敗就中止", async DIRTY => {
      const { run } = setup();
      const result = await run(`refresh ${tag}`, { DIRTY });
      expect(result.status).not.toBe(0);
      expect(result.output).toContain(DIRTY);
      expect(result.log).not.toMatch(/migrate deploy|up -d --no-deps app/);
    },
  );

  it("還原失敗或尚未完成清理時不能啟動", async () => {
    const { run } = setup();
    expect((await run(`refresh ${tag}`, { RESTORE_ERROR: "1" })).status).not.toBe(0);
    const result = await run(`start ${tag}`);
    expect(result.status).not.toBe(0);
    expect(result.log).not.toMatch(/migrate deploy|up -d --no-deps app/);
  });

  it.each(["latest", "develop", "v1.2.3", "sha-abcdef0", "a".repeat(40),
    "staging-abc", tag.slice(0, -1), tag + "0", tag.replace("abc", "ABC"),
  ])("啟動與重建均拒絕 %s", async invalid => {
    const { run } = setup();
    for (const command of ["start", "refresh"]) {
      const result = await run(`${command} ${invalid}`);
      expect(result.status).toBe(1);
      expect(result.output).toContain("同源檢查會阻擋測試站後台寫入");
      expect(result.log).not.toContain("docker-compose");
    }
  });

  it("已完成清理才可直接啟動", async () => {
    const { run } = setup();
    const result = await run(`start ${tag}`, { READY: "verified" });
    expect(result.status).toBe(0);
    expect(result.log).toContain("up -d --no-deps app");
    expect(result.log).not.toMatch(/pg_dump|dropdb/);
  });

  it("移除前必須輸入完整專案名", async () => {
    const { run } = setup();
    expect((await run("destroy", {}, "yes\n")).log).not.toContain("down -v");
    expect((await run("destroy", {}, "lin_blog_staging\n")).log).toMatch(/-p lin_blog_staging .* down -v/);
  });
});

it("每張實體表只列入一份清單，並保留遷移紀錄", () => {
  const source = readFileSync(script, "utf8");
  const copied = source.match(/copied=\(([^)]+)\)/)![1].trim().split(/\s+/);
  const excluded = source.match(/excluded=\(([^)]+)\)/)![1].trim().split(/\s+/);
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const models = [...schema.matchAll(/^\s*model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)];
  const tables = models.map(m => m[2].match(/@@map\("([^"]+)"\)/)?.[1] ?? m[1]);
  // 雙方都是清單的具名關聯，Prisma 會自動建立「_關聯名」資料表
  const lists = [...schema.matchAll(/\w+\[\]\s+@relation\("(\w+)"\)/g)].map(m => `_${m[1]}`);
  const joins = lists.filter((name, index) => lists.indexOf(name) !== index);
  expect(joins).toContain("_PostTags");
  expect(copied).toContain("_prisma_migrations");
  expect([...copied, ...excluded].sort()).toEqual([...tables, ...joins, "_prisma_migrations"].sort());
});

it("媒體庫保留原始檔名並清除裁切來源", () => {
  const sql = readFileSync(script, "utf8");
  expect(sql).toContain('UPDATE "Upload" SET "sourceStorageKey"=NULL, "sourceMimeType"=NULL;');
  expect(sql).not.toMatch(/"originalName"\s*=/);
});

it("測試映像只推送已掃描的專用標籤，建置時不傳追蹤編號", () => {
  const workflow = readFileSync("../.github/workflows/staging-image.yml", "utf8");
  expect(workflow).toContain(':staging-${GITHUB_SHA}');
  expect(workflow).toContain("NEXT_PUBLIC_SITE_URL=https://staging.linstar.win");
  expect(workflow).toContain("NEXT_PUBLIC_APP_ENV=staging");
  expect(workflow).toContain("if: github.ref == 'refs/heads/develop'");
  expect(workflow).not.toContain("secrets.");
  expect(workflow).toContain("NEXT_PUBLIC_RECAPTCHA_SITE_KEY=6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI");
  const compose = readFileSync("../docker-compose.staging.yml", "utf8");
  expect(compose).toContain("RECAPTCHA_SECRET_KEY: 6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe");
  expect(compose).toContain("RECAPTCHA_ALLOWED_HOSTNAMES: testkey.google.com");
  expect(workflow).not.toMatch(/NEXT_PUBLIC_(GA|GTM|FB_PIXEL)_ID|push: true|metadata-action/);
  expect(workflow).toMatch(/load: true[\s\S]*tags: \$\{\{ env.IMAGE \}\}[\s\S]*scan-image\.sh "\$IMAGE"[\s\S]*docker push "\$IMAGE"/);
});
