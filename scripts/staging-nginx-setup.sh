#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
[[ $EUID == 0 ]] || { echo "請由站長以 sudo 執行" >&2; exit 1; }
template=$(cd "$(dirname "$0")/.." && pwd)/nginx/sites/staging.linstar.win.conf.example
site=/etc/nginx/sites-available/staging.linstar.win
link=/etc/nginx/sites-enabled/staging.linstar.win
auth=/etc/nginx/lin-blog-staging.htpasswd
exec 9>/run/lin-blog-staging-nginx.lock
flock -n 9 || { echo "已有安裝作業進行中" >&2; exit 1; }
if [[ -L $site || -L $auth || ( ( -e $link || -L $link ) && $(readlink "$link") != "$site" ) ]]; then
  echo "既有路徑不符，已停止安裝" >&2
  exit 1
fi
IFS= read -r -p "測試站帳號：" user </dev/tty
[[ $user =~ ^[a-zA-Z0-9._@-]+$ ]] || { echo "帳號格式錯誤" >&2; exit 1; }
IFS= read -rs -p "測試站密碼：" password </dev/tty
echo
[[ -n $password ]] || { echo "密碼不可空白" >&2; exit 1; }
IFS= read -rs -p "再次輸入測試站密碼：" confirm </dev/tty
echo
[[ $password == "$confirm" ]] || { echo "兩次密碼不同，已取消安裝" >&2; exit 1; }
hash=$(printf '%s\n' "$password" | openssl passwd -apr1 -stdin)
unset password confirm

tmp=$(mktemp -d /etc/nginx/.staging.XXXXXXXX)
pending=no
cleanup() {
  if [[ $pending == yes ]]; then
    echo "安裝失敗，正在還原測試站設定" >&2
    for file in "$auth" "$site" "$link"; do
      backup=$tmp/$(basename "$(dirname "$file")")
      if [[ -e $backup || -L $backup ]]; then
        mv -fT "$backup" "$file"
      else
        rm -f "$file"
      fi
    done
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
for file in "$auth" "$site" "$link"; do
  if [[ -e $file || -L $file ]]; then
    cp -a "$file" "$tmp/$(basename "$(dirname "$file")")"
  fi
done
printf '%s:%s\n' "$user" "$hash" > "$tmp/password"
install -o root -g www-data -m 640 "$tmp/password" "$tmp/new-auth"
install -o root -g root -m 644 "$template" "$tmp/new-site"
pending=yes
mv -fT "$tmp/new-auth" "$auth"
mv -fT "$tmp/new-site" "$site"
if [[ ! -L $link ]]; then ln -s "$site" "$link"; fi
nginx -t
systemctl reload nginx
pending=no
echo "測試站設定已載入"
