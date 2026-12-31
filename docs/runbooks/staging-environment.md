# 測試環境操作手冊

測試網址是 https://staging.linstar.win 。驗收完立即停止，主機重開機後不會自動啟動。以下是待執行的安裝與驗收步驟，主機規格依站長提供的資料，尚未實機驗證。

## 取得測試版本

推送到 develop 且變更 `web/**` 或 [staging-image.yml](../../.github/workflows/staging-image.yml) 時，GitHub Actions 會建置測試站映像。也可在 Actions 手動選擇 develop 分支執行「建置測試站映像」。只有掃描通過才會推送至 GHCR，不會自動部署。

從成功執行的紀錄複製完整提交 SHA（40 位小寫十六進位），在操作終端機設定版本。每次更換版本或開啟新終端機時重做這一步。

```bash
read -r -p "完整提交 SHA：" sha
tag="staging-$sha"
```

`refresh` 和 `start` 只接受 `staging-<完整提交 SHA>`。建置時固定使用測試網址及 `NEXT_PUBLIC_APP_ENV=staging`，讓後台寫入通過同源檢查。使用 Google 公開的 reCAPTCHA v2 測試金鑰（固定通過驗證），不傳入 GA、GTM 或 Pixel 編號，nginx CSP 提供第二層保護。

## 首次建立

1. 部署帳號 paul 使用獨立目錄（例如 ~/lin-blog-staging），保留 [Compose 設定](../../docker-compose.staging.yml)、[操作腳本](../../scripts/staging.sh)、[nginx 安裝腳本](../../scripts/staging-nginx-setup.sh) 和 [站台範本](../../nginx/sites/staging.linstar.win.conf.example) 的相對位置。在該目錄執行下列指令。確認可用 Docker、docker-compose 1.29.2、OpenSSL、flock，並已登入 GHCR。不必複製正式站設定。
2. 站長確認萬用憑證涵蓋測試網域、nginx 已載入 [訪客 IP 設定](../../nginx/conf.d/client-ip.conf)。在自己的終端機檢閱腳本與範本後執行 `sudo ./scripts/staging-nginx-setup.sh`。帳號會回顯，密碼需輸入兩次且不回顯，兩次不同就取消安裝。腳本安裝獨立站台及 root:www-data、640 的密碼檔，通過 nginx -t 才重新載入，失敗時還原。重跑可替換基本驗證帳密。
3. 站長在 Cloudflare 新增 staging 的 A 記錄（Proxy 開啟），以 `dig` 確認可查到後再繼續。確認 Cloudflare 使用完整嚴格 TLS 且測試網域略過快取。先確認 HTTPS 未帶帳密回應 401，再啟動應用程式。
4. paul 執行以下指令，使用上方設定的測試版本。日常操作不需 sudo。

```bash
./scripts/staging.sh init
./scripts/staging.sh refresh "$tag"
./scripts/staging.sh status
```

`init` 在 ~/.config/lin-blog（700）建立 staging.env（600），已有設定就保留。管理者為 admin@example.invalid，密碼可在私人終端機以 `grep '^ADMIN_PASSWORD=' ~/.config/lin-blog/staging.env` 查看。基本驗證與後台使用不同帳密。

## 更新與資料範圍

- `refresh <版本>` 會捨棄測試資料與上傳圖片。它停止測試應用程式，從 blog_db 唯讀匯出到權限 600 的暫存檔，重建測試資料庫，還原後移除聯絡信箱與作者姓名，關閉通知及寄信。正常退出與可捕捉的中斷會移除暫存檔。下次取得鎖後會清除殘留的 `dump.*` 與 `init.*`。若正式庫 public 有未分類的表，腳本會列出表名並在匯出前中止。
- 不匯入正式帳號、訂閱與寄送紀錄、合作聯絡、保留狀態、瀏覽與活動紀錄、頁面草稿、公開中文章與案例未發布的變更（`PostDraft`）及歷史快照。依文章作者識別碼重建停用帳號。遷移前後均核對，建立測試管理者後只從正式站公開 API 下載未刪除的公開圖片至 /app/storage/uploads。保留媒體庫原始檔名，清除 sourceStorageKey 與 sourceMimeType。未公開檔案與裁切原圖不下載。測試庫會保留文章草稿、已刪除文章與案例的內部指標與備註。頁面、設定與媒體說明也可能含敏感內容，因此測試站只給站長本人使用。
- `start <版本>` 沿用已完成 refresh 的測試資料並套用遷移。還原、核對或圖片下載中斷後請重跑 refresh。不要手動繞過腳本啟動。
- 主機只有 1 CPU、961 MB 記憶體。拉取映像前後及啟動應用程式前，須有至少 250 MB 可用記憶體、1 GB 可用交換空間，且 `/var/lib/docker` 與 `$HOME` 所在磁碟各至少剩 3 GB。Compose 2.4 的 mem_limit 套用於服務及一次性容器，應用程式上限 320 MB（含 swap 合計 640 MB），資料庫 96 MB。啟動前後比較正式站回應時間與 docker stats，若明顯變慢或發生記憶體不足，立即停止測試站。

## 日常驗收

1. 以 `./scripts/staging.sh start "$tag"` 啟動或以 refresh 重建。確認健康狀態、測試站只有 127.0.0.1:3101 對主機開放，資料庫沒有對外連接埠。
2. 以無痕視窗確認所有 HTTPS 路徑（含圖片）需密碼，檢查 301、401、200、404 均有禁止收錄、HSTS、nosniff 與 CSP 標頭。登入後檢查圖片及影片，在瀏覽器網路面板確認沒有成功送出 GA、GTM 或 Pixel 請求。測試站不設定寄信、GA4 報表、R2 或排程。
3. 確認 /admin 轉到本站 /login，使用測試管理者登入。用假資料測試訂閱與合作聯絡，確認測試庫有紀錄且沒有寄信。若驗證失敗，先查測試金鑰、回傳的主機名稱 `testkey.google.com` 及 CSP。不要使用正式站帳密或真實聯絡資料。
4. 在測試後台儲存草稿並重新整理，確認變更保留且版型預覽成功。檢查媒體庫原始檔名，並確認標準網址、站點地圖及 RSS 使用測試網域。

## 停止與移除

- paul 驗收完執行 `./scripts/staging.sh stop`，再執行 `./scripts/staging.sh status` 確認已停止。
- 永久移除時，站長先移除 staging DNS 記錄。paul 執行 `./scripts/staging.sh destroy`，輸入 lin_blog_staging，移除測試專案的容器、網路及磁碟區。確認不再使用後再刪除個人設定目錄中的 staging.env。
- 站長用 sudo 移除 /etc/nginx/sites-enabled/staging.linstar.win 連結，執行 `sudo nginx -t && sudo systemctl reload nginx`。若失敗，還原連結。成功後才移除 /etc/nginx/sites-available/staging.linstar.win 與 /etc/nginx/lin-blog-staging.htpasswd。保留共用憑證、訪客 IP 設定與正式站台。
