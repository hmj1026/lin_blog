# Changelog

All notable changes to this project will be documented in this file.

## 1.16.0 — 2026-12-30 — 發布前檢查、自動代稱與搜尋分享設定

V9 改版第 1 步。發布前會檢查內容是否完整，新文章自動產生不重複的網址代稱。

### 升級注意事項

- **資料庫、環境變數、`docker-compose.yml`**：沒有變更
- **發布規則**：內容清理後沒有文字或圖片、仍含「【待補】」、案例缺產業或公開指標未填完時，不能發布或排程。已發布的內容不會下架，下次儲存時才套用
- **已排程的內容**：到發布時間仍不符規則時維持未公開，並在後台顯示原因
- **新代稱**：禁止空白與 `%`；沒有變更的舊代稱不受影響
- **匯入**：標記為發布或排程但不符規則的文章不會匯入，會列出原因，其他文章照常匯入
- **GTM**：自訂事件名稱為 `reader.contact_submitted` 與 `reader.newsletter_requested`，請勿再轉送到同一個 GA4。部署後執行 `npm run check:gtm` 確認沒有重複計算，說明見 `docs/runbooks/google-traffic-reports.md`
- **退版**：退回 v1.15.0 映像即可，資料庫不需還原

### 新增功能 (feat)

- **posts**: 新增、更新、還原、批次、匯入與定時發布套用同一套檢查，一次列出所有問題並移到要修正的欄位；內容含 `<script>` 時立即提醒（#259）
- **posts**: 依標題自動產生代稱，避開現有文章、垃圾桶與改名前的代稱，手動修改後不再更新（#259）
- **posts**: 搜尋標題、搜尋描述與分享圖片整併為「搜尋與分享」，可預覽搜尋與社群分享結果（#259）
- **seo**: 文章與案例輸出標準網址，帶追蹤參數的網址不再視為不同頁面（#259）
- **流量分析**: 改用易懂的名稱，例如「訪客瀏覽明細」「本站瀏覽紀錄（非 GA4）」，每篇文章旁新增「查看成效」（#259）
- **analytics**: 合作聯絡與電子報申請成功時也送事件給 GTM；新增 `npm run check:gtm` 檢查 GTM 是否重複設定同一個 GA4（#259）

## 1.15.0 — 2026-12-30 — 流量分析、新儀表板與首頁編輯改善

後台可直接查看 GA4 與 Search Console 的流量分析，首頁區塊可點預覽編輯，圖片可自由裁切並保留原圖。

### 升級注意事項

- **資料庫**：新增四個 migration，只加欄位，不改寫既有資料：
  - `20261230120000_add_post_view_source`：文章瀏覽來源
  - `20261230130000_add_chrome_switches`：頁首與頁尾的顯示開關
  - `20261230140000_add_upload_source`：上傳的原圖
  - `20261230150000_add_traffic_advice_rules`：文章建議的門檻
- **`docker-compose.yml`**：有變更，部署前先在主機更新
- **環境變數**：新增選填的 `GOOGLE_SERVICE_ACCOUNT_KEY_BASE64`、`GA4_PROPERTY_ID`、`SEARCH_CONSOLE_SITE_URL`；未設定時流量分析顯示「尚未設定」，其他功能照常。設定步驟見 `docs/runbooks/google-traffic-reports.md`
- **GA4**：將 `contact_submitted` 與 `newsletter_requested` 標記為重要事件，「讀者行動」才會有數字
- **首頁圖片**：圖框改為完整顯示圖片，橫式封面會出現底色；要填滿請重新裁成 1:1
- **原圖**：從檔案裁切時會另存原圖，增加儲存用量；升級前已裁切的圖片沒有原圖，只能從現有畫面再裁切
- **首頁發布**：顯示中的區塊必須有標題才能發布
- **變更紀錄**：升級前在站點設定留下的導覽開關紀錄不能還原
- **API**：移除 `GET /api/analytics/stats`；`PUT /api/site-settings` 不再接受導覽、搜尋入口、社群連結與頁尾電子報的開關
- **退版**：先發布或捨棄首頁草稿，再退回 v1.14.0 映像；資料庫不需還原

### 新增功能 (feat)

- **流量分析**: 新增流量分析頁，可依 7／28／90 天與管道查看來源、趨勢、文章表現、裝置與單篇文章成效，原「文章統計」併入此頁（#253、#254）
- **儀表板**: 改為待處理事項與近 28 天流量，並列出建議檢查的文章，判斷門檻可調整（#256）
- **analytics**: 合作聯絡與電子報申請成功時送出 GA4 事件；合作聯絡送出後轉到感謝頁（#255）
- **首頁**: 點草稿預覽即可編輯區塊，新增搜尋入口、頁尾社群連結與電子報的顯示開關（#251）
- **首頁**: 導覽開關改隨首頁草稿發布，會公開或關閉頁面時先確認（#250）
- **首頁**: 編輯精選可直接更換文章，區塊可收合，必填欄位空白時跳到該欄位（#249）
- **圖片**: 裁切框可自由調整、可輸入寬高，新增原始比例與 4:5；保留原圖，既有圖片可重新裁切（#245、#252）
- **媒體庫**: 可一次上傳多個檔案，失敗的檔案可單獨重試（#247）

### 修正 (fix)

- **analytics**: 站內統計的來源改由上一頁與網址參數判斷，不再幾乎都算成站內；升級前的紀錄標示為「未記錄」（#248）
- **analytics**: 登入過後台的瀏覽器在登出前不載入第三方追蹤（#248）
- **圖片**: 裁切後保留透明背景，手機直拍照自動轉正，GIF 保留動畫（#245）

### 測試與維運 (test/ci/chore)

- **deps**: 新增 `@zag-js/image-cropper` 與 `@zag-js/react`，移除 `react-easy-crop`（#245）
- **deps**: 更新 `@aws-sdk/client-s3`（#246）

## 1.14.0 — 2026-12-28 — 首頁圖片改為 1:1 與手機、iPad 版面修正

首頁所有圖片改為 1:1，並修正後台在手機與 iPad 上的版面。

### 升級注意事項

- **資料庫**：沒有新的 migration
- **環境變數**：沒有變更
- **首頁圖片**：現有的橫式主視覺與「關於」照片會從中央裁成正方形，原檔不變；部署後請檢視，必要時在後台重新裁切或換圖
- **部署**：移除停用的 CD workflow，維持人工部署
- **退版**：可直接退回 v1.13.1 映像

### 新增功能 (feat)

- **首頁**: 文章封面改為 1:1 完整呈現，後台建議尺寸與裁切預設同步調整，並新增正方形預設圖（#236）
- **首頁**: 主視覺、「關於」與精選案例的圖片改為 1:1（#241）
- **admin**: 首頁設定與關於我的預覽在 1024px 以上與編輯區並排，較窄時以「編輯／預覽」按鈕切換（#241）

### 修正 (fix)

- **admin**: 在手機編輯既有文章或案例時，畫面不再左右溢出（#241）
- **seo**: 補上預設社群分享圖，沒有封面的文章分享時有縮圖（#237）

### 測試與維運 (test/ci/chore)

- **e2e**: 後台寬度檢查改為 360、390、768、1024、1280px，並涵蓋既有內容的編輯頁（#241）
- **ci**: 移除停用的 CD workflow（#240）
- **deps**: 更新 `@aws-sdk/client-s3` 與 `lucide-react`（#234）

## 1.13.1 — 2026-12-28 — 文章代稱重複的錯誤說明

儲存文章時若代稱已被使用，改為說明是哪一篇文章占用，不再顯示「系統發生錯誤，請稍後再試」。

### 升級注意事項

- **資料庫**：沒有新的 migration
- **環境變數**：沒有變更
- **退版**：可直接退回 v1.13.0 映像

### 修正 (fix)

- **posts**: 新增、編輯與匯入文章遇到代稱重複時，指出占用的文章；占用者在垃圾桶時一併說明處理方式

## 1.13.0 — 2026-12-26 — 依賴大版本升級與可選寄信服務

升級 Tailwind CSS 4、Prisma 7、TypeScript 7 與 ESLint 10，寄信服務可選擇 Resend 或 Cloudflare。

### 升級注意事項

- **資料庫**：沒有新的 migration
- **`docker-compose.yml`**：有變更，部署前先在主機更新
- **環境變數**：新增選填的 `EMAIL_PROVIDER`、`CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_EMAIL_API_TOKEN`；不設定時沿用 Resend
- **瀏覽器**：最低需要 Safari 16.4、Chrome 111 或 Firefox 128
- **電子報**：先前的管理者測試信結果會失效，啟用補寄前須重新寄送測試信
- **退版**：可直接退回 v1.12.4 映像

### 新增功能 (feat)

- **email**: 以 `EMAIL_PROVIDER` 選擇 Resend 或 Cloudflare，電子報與合作聯絡通知共用；隱私權頁顯示實際使用的服務。使用 Cloudflare 時，結果不明的信不自動重試，改由人工核對（#232）

### 測試與維運 (test/chore)

- **deps**: Tailwind CSS 升級到 4，外觀維持不變（#230）
- **deps**: Prisma 升級到 7，改用 PostgreSQL adapter 連線（#231）
- **deps**: 型別檢查改用 TypeScript 7（#229）
- **deps**: ESLint 升級到 10（#228）
- **test**: 對比檢查支援 oklch 顏色（#230）

## 1.12.4 — 2026-12-26 — 核心模組整理與追蹤守門

整理文章、變更紀錄、首頁與後台的核心模組，並修正訂閱頁的第三方追蹤清除與文章同時儲存的死結。

### 升級注意事項

- **資料庫、環境變數、部署腳本與 `docker-compose.yml`**：沒有變更
- **退版**：可直接退回 v1.12.3 映像

### 問題修復 (fix)

- **analytics**: 從其他頁站內換頁進入訂閱確認與管理頁時，會重新載入以清除第三方追蹤；所有不追蹤的頁面改由根版面統一判斷（#224）
- **posts**: 同一篇文章同時儲存時不再互相死結（#223）
- **revisions**: 已刪除的精選案例在變更紀錄顯示為「已刪除的項目」（#223）
- **db**: 流量頁篩選文章、定時發布後的回讀與標籤查找排除已刪除的資料（#224）

### 重構 (refactor)

- **modules**: 整併變更紀錄、首頁與導覽讀取、文章與分類標籤的用例，資料庫錯誤碼只在模組內轉換（#223）
- **api**: 後台寫入端點統一經 `guardedRoute` 檢查權限與來源（#223、#224）
- **admin**: 分類與標籤管理共用同一元件，文章表單的草稿、自動儲存與版本衝突處理抽成獨立模組（#223）

### 測試與維運 (test/docs)

- **test**: 自動檢查軟刪除資料的讀取、公開頁網址拼接與資料庫錯誤碼的使用位置（#224）
- **docs**: 文件路徑檢查涵蓋 `web/src` 的相對路徑，並更新 `AGENTS.md` 的規則表（#224）

## 1.12.3 — 2026-12-26 — 日期時間一律為台北時間

修正文章日期少一天與後台部分頁面的時間早 8 小時，並讓按鈕在可以操作之前維持停用。

### 升級注意事項

- **資料庫、環境變數、部署腳本與 `docker-compose.yml`**：沒有變更
- **文章日期**：台北時間 0 到 8 點發布的文章，顯示日期會改為正確的當天；只影響顯示，不修改資料
- **退版**：可直接退回 v1.12.2 映像

### 問題修復 (fix)

- **time**: 文章日期、活動紀錄與流量頁一律顯示台北時間，與 CSV 匯出相同；後台的日期時間統一為 `YYYY-MM-DD HH:mm:ss`（#220）
- **ui**: 按鈕在頁面可以操作之前維持停用，避免點了沒有反應（#220）
- **posts**: 匯入文章遇到系統錯誤時顯示通用說明並記錄日誌，不再顯示資料庫錯誤原文（#220）

### 測試與維運 (test/docs)

- **test**: 時區、錯誤原文、按鈕停用與 E2E 按鍵時機由 ESLint 檢查；E2E 伺服器不套用一般 API 限流，正式環境不受影響（#220）
- **docs**: `AGENTS.md` 列出重複犯過的錯與各自的檢查（#220）

## 1.12.2 — 2026-12-25 — 修正發佈時間偏移

修正在後台開啟並儲存文章時，發佈時間提早 8 小時的問題；發佈時間未到的文章在後台列為「已排程」。

### 升級注意事項

- **資料庫、環境變數與 `docker-compose.yml`**：沒有變更
- **既有文章的發佈時間**：已經偏移的不會自動更正，部署後請核對，並在編輯頁改回
- **部署腳本**：`scripts/deploy.sh` 有變更，須重新複製到主機的 `/var/www/products/`；從 v1.12.0 或更早版本升級時，`scripts/backup-db.sh` 也要一併複製
- **退版**：可直接退回 v1.12.1 映像；退版期間再儲存文章，發佈時間仍會偏移

### 問題修復 (fix)

- **admin**: 編輯頁的發佈時間一律以台北時間讀寫，不受伺服器與瀏覽器時區影響（#217）
- **admin**: 狀態為「已發佈」但發佈時間未到的文章，在列表、狀態篩選與儀表板列為「已排程」，編輯頁有提示（#217）
- **admin**: 操作完成後，鍵盤焦點回到原按鈕（#217）
- **scripts**: 修正以相對路徑執行部署時找不到備份腳本（#215）

### 測試與維運 (test/docs)

- **test**: 消毒的隨機輸入測試分段執行，避免主機忙碌時逾時（#217）
- **docs**: 記錄合作聯絡的正式站查證結果與備份保留方式，封存規格（#216）

## 1.12.1 — 2026-12-25 — 備份權限與依賴修正

收緊資料庫備份的檔案權限，並更換有已知弱點的間接依賴。網站功能與畫面沒有變更。

### 升級注意事項

- **資料庫、環境變數與 `docker-compose.yml`**：沒有變更
- **部署腳本**：`scripts/backup-db.sh` 有變更，須重新複製到主機的 `/var/www/products/`，與 `deploy.sh` 放在同一目錄
- **備份目錄**：舊主機執行一次 `sudo chmod 700 /var/backups/lin_blog`。之後由非 root 帳號還原每日備份時需要 `sudo`
- **退版**：可直接退回 v1.12.0 映像

### 安全修正 (security)

- **scripts**: 資料庫備份只允許執行帳號讀寫，並在每次備份時收緊保留期內的舊檔（#211）
- **deps**: Google Cloud Storage 用戶端使用的 `uuid` 換成修補版（GHSA-w5hq-g745-h8pq）；網站沒有呼叫有弱點的函式，實際不受影響（#212）

## 1.12.0 — 2026-12-25 — 筆記風版型、實戰案例與後台整理

新增筆記風版型與完整的實戰案例管理；「關於我」可設定搜尋顯示文字，後台設定重新歸位，並修正逐頁操作找到的問題。

### 升級注意事項

- **資料庫**：6 個 migration，都只新增，既有文章的內容、狀態與網址不變
- **文章分類**：缺少時補上「社群與內容」「品牌與設計」「生活靈感」三個分類。只掛在已刪除「策略」「社群」的文章補到「行銷策略」「社群與內容」，其餘沒有分類的既有文章補到「行銷策略」；可在後台再調整
- **範例案例**：新增三篇「【範例】」案例草稿、三個產業與三個服務標籤。範例不會公開，也不能直接發布
- **版型**：目前啟用的版型不變；筆記風由管理者預覽後切換
- **環境變數、部署腳本與 `docker-compose.yml`**：沒有變更
- **退版**：可退回 v1.11.0 映像，資料庫不需還原。退版前先發布或捨棄首頁草稿；若已關閉實戰案例頁或「關於我」的標題區，退版後這些設定不生效。詳見 `docs/deployment.md`

### 新功能 (feat)

- **layouts**: 新增筆記風版型，含首頁、內頁、深色模式與手機版，與編輯風共用首頁內容（#199）
- **layouts**: 首頁各區可填眉標與貼紙文字，精選文章可設定首頁專用封面，最新文章可排除編輯精選（#199）
- **cases**: 後台新增實戰案例列表、產業管理與成果指標；品牌名稱與指標預設不公開，公開前提示確認授權（#200）
- **cases**: `/cases` 可依產業篩選並顯示指標摘要；首頁可放一筆精選案例；`/portfolio` 轉到 `/cases`（#200）
- **about**: 「關於我」可設定 SEO 標題、說明與隱藏頁面標題區（#206）
- **admin**: 經典版文案與導覽開關移到「外觀與首頁」，站點設定列出各項設定的位置（#207）
- **admin**: 儀表板提醒首頁缺少的內容；文章列表可篩選「未分類」；活動紀錄可匯出 CSV（#207）

### 安全修正 (security)

- **settings**: 公開的站點設定 API 不再回傳「關於我」的文字，頁面關閉時不會外洩（#206）

### 問題修復 (fix)

- **posts**: 為沒有使用中分類的既有文章補上分類，分類篩選不再漏列（#203、#204）
- **layouts**: 手機選單在頁面載入完成前停用，避免按了沒有反應（#200）
- **admin**: 分類、標籤與角色代稱重複時說明原因，不再顯示系統錯誤（#207）
- **admin**: 修改角色、分類或標籤名稱時清單不再跳動，避免改到別的項目（#207）
- **admin**: 按「清除」後所有篩選欄位回到預設（#207）
- **admin**: 沒有上傳權限時不顯示上傳入口；上傳失敗的原因顯示在裁切視窗內（#207）
- **admin**: 儲存失敗改以紅字與中文說明；確認視窗關閉後焦點回到原按鈕；手機上的小按鈕加大（#207）

### 行為變更

- 筆記風頁尾不放電子報訂閱表單，文章頁與案例頁仍有（#205）
- 文章總覽與生活文章的分類篩選只列有公開文章的分類
- 從未儲存首頁設定的網站，編輯風導覽改用新的預設項目；已儲存的設定不變
- 案例內頁的標籤改為不帶連結的文字
- 填寫 SEO 標題後，`/about` 的瀏覽器分頁標題會改變

## 1.11.0 — 2026-12-25 — 安全修正、頁面草稿與合作聯絡

修正多項後台安全問題；首頁與關於我可以先存草稿、預覽再發布，並新增合作聯絡表單、媒體選擇器與電子報匯出。

### 升級注意事項

- **資料庫**：14 個 migration，除一項清理外都只新增。清理只針對電子報標題與說明中與舊範例完全相同的文字
- **部署腳本**：部署前須在主機更新 `docker-compose.yml`，並重新複製 `scripts/deploy.sh` 與 `scripts/backup-db.sh` 到主機同一目錄。新版腳本先備份、套用 migration，成功才啟動新版
- **後台網址**：後台儲存只接受由 `NEXT_PUBLIC_SITE_URL` 的網域送出；從其他網域進後台只能瀏覽。建議在主機將其他網域的 `/admin`、`/login` 轉到正式後台網域，範例見 `docs/deployment.md`
- **CDN 快取**：部署後清除 `/api/files/*` 的快取，讓舊檔案套用新的安全標頭
- **環境變數**：新增選填的 `CONTACT_FROM_EMAIL`、`CONTACT_RATE_LIMIT_WINDOW_SECONDS` 與 `CONTACT_RATE_LIMIT_MAX`，不設定也可運作
- **合作聯絡表單**：預設關閉。開啟前先確認 reCAPTCHA 網域、每日排程與備份週期
- **退版**：可退回 v1.10.0 映像。退版前先將「隱藏」分類改回專業；若曾切換版型，重新升級後要核對後台顯示的版型；退版期間不會清除到期的聯絡資料

### 安全修正 (security)

- **content**: 強化原始 HTML 的消毒，內嵌頁框只執行系統腳本；特製內容不再讓伺服器長時間忙碌（#194）
- **media**: 上傳限制檔案類型，非媒體檔與 SVG 直接開啟時改為下載；刪除媒體時不再漏看剛寫入的引用（#194、#195）
- **admin**: 後台寫入一律檢查請求來源，並以測試守住之後新增的端點（#195、#197）
- **auth**: 登入後只導向後台頁面；登入頁、聯絡頁與後台不載入第三方追蹤（#196、#197）
- **posts**: 未到發布時間的文章不再能由公開的單篇 API 讀取（#195）

### 新功能 (feat)

- **admin**: 後台外觀改版，選單重新分組（#188）
- **admin**: 分類、標籤、設定與頁面留下變更紀錄，可比較並還原；刪除的內容可復原（#189）
- **layouts**: 版型改為集中登錄，內頁沿用同一套結構（#190）
- **routing**: 文章、案例、分類與標籤改代稱後，舊網址以 301 轉到新網址（#193）
- **web**: 新增 `/life` 生活文章總覽；分類可設為「隱藏」，文章仍可閱讀（#193）
- **drafts**: 首頁設定與關於我可自動儲存草稿、預覽桌機與手機畫面，再由管理者發布（#194）
- **media**: 共用媒體選擇器、替代文字與圖片說明；文章封面可設定替代文字（#195）
- **inquiries**: 合作聯絡表單與後台收件管理，資料保存 180 天後永久清除；可匯出 CSV（#196）
- **newsletter**: 電子報設定集中管理，名單顯示同意版本與訂閱位置，可匯出與依當事人要求永久刪除個資（#198）

### 問題修復 (fix)

- **web**: 文章總覽的分類篩選改用代稱，名稱與代稱不同時不再查不到文章（#190）

### 行為變更

- `/blog` 不再列出生活文章，生活文章改列於 `/life`
- 聯絡頁沒有自訂標題時，預設標題由「聯絡我」改為「合作聯絡」
- 訂閱表單開始顯示後台填寫的標題與說明
- 儲存原始 HTML 時，`svg`、`math`、`iframe` 等元素連同內容移除；已儲存的內容不變

### 測試與維運 (test/ci/chore)

- **deploy**: 部署時先備份並套用 migration，失敗就不啟動新版（#191）
- **test**: 修正文章目錄測試偶發失敗（#186）

## 1.10.0 — 2026-12-24 — 品牌分頁圖示與表單改善

瀏覽器分頁換上品牌圖示；表單輸入框更清楚，文章儲存失敗時會直接指出要修正的欄位。

### 升級注意事項

- **資料庫**：沒有變更
- **環境變數**：沒有新的項目
- **退版**：可直接退回 v1.9.0 映像
- **分頁圖示**：瀏覽器可能暫存舊圖示，重新整理或重開分頁後更新

### 新功能 (feat)

- **web**: 分頁圖示改為品牌書本圖形，並提供舊瀏覽器與手機主畫面使用的格式（#183）

### 問題修復 (fix)

- **ui**: 輸入框、選單與編輯區的外框更清楚，各版型與深色模式的對比至少 3:1（#181）
- **editor**: 文章儲存驗證失敗時，自動移到有問題的欄位並顯示原因（#181）
- **editor**: 儲存會移除格式時，改用站內確認視窗提醒，不再使用瀏覽器內建視窗（#181）

### 文件與維運 (docs/chore)

- **docs**: 整併 `docs/` 目錄並修正與程式不符的說明，領域詞彙表改名為 `GLOSSARY.md`（#182）
- **docker**: 建置映像時排除本機測試產物與上傳檔案（#182）

## 1.9.0 — 2026-12-23 — 後台操作改善與原始 HTML 預覽

後台表格在桌機可以直接操作，按鈕更容易閱讀；原始 HTML 可以先預覽再儲存。

### 升級注意事項

- **資料庫**：沒有變更
- **環境變數**：沒有新的項目
- **退版**：可直接退回 v1.8.4 映像
- **外觀**：帶透明度的專案顏色先前沒有作用，升級後會開始顯示，公開頁最明顯的是首頁主圖下方的漸層

### 新功能 (feat)

- **editor**: 原始 HTML 模式新增預覽彈窗，不必先存檔；過濾規則與公開頁相同（#178）

### 問題修復 (fix)

- **admin**: 文章列表的動作按鈕在桌機與平板都看得到，過長的標題與網址不再撐開表格（#177）
- **admin**: 分類與標籤的名稱欄位不再被壓縮（#177）
- **ui**: 按鈕的邊框、焦點框與對比修正，主要、次要與刪除按鈕容易分辨（#177）
- **web**: 在原始 HTML 文章上第一次滾動不再沒有反應（#178）
- **a11y**: 每頁可用鍵盤跳到主要內容，並遵守系統的減少動態設定；登入與電子報欄位支援自動填入（#176）
- **admin**: 儀表板 30 天圖表的日期可完整閱讀（#176）

### 程式整理 (refactor)

- **admin**: 後台對話框改用瀏覽器原生的 `<dialog>`，由瀏覽器處理焦點與 Esc 關閉（#178）

## 1.8.4 — 2026-12-23 — 升級 Prisma 6 與維護排程

維護版本：升級資料庫套件，並讓定時發布的排程可由部署帳號執行。網站畫面不變。

### 升級注意事項

- **資料庫**：一個 migration，為文章的分類與標籤關聯表補上主鍵；已有主鍵時不變。部署前先備份
- **退版**：可退回 v1.8.3 映像，不需還原資料庫
- **環境變數**：沒有新的項目；`UPLOADTHING_TOKEN` 已不使用，可以移除
- **定時發布**：需要在主機設定排程才會執行，步驟見 `docs/runbooks/newsletter-consent-lifecycle.md`

### 問題修復 (fix)

- **security**: IPv6 訪客的限流改以 /64 網段計算，更換位址不再能繞過（#165）
- **api**: 後台 API 收到格式錯誤的 JSON 時回 400 並說明原因，不再回 500（#165）
- **ops**: 維護排程改由部署帳號執行，不需要 root，結果寫入系統日誌（#167）

### 程式整理 (refactor)

- **newsletter**: 程式、畫面與測試統一使用「訂閱關係」的名稱，移除舊名稱；資料表、API 路徑與權限代號不變（#166、#168、#169、#170）
- 移除沒有使用的 `/api/uploadthing` 端點與文章查詢（#165）

### 依賴與維護 (chore)

- **deps**: Prisma 升級至 6.19.3；映像包含 migration 指令的完整依賴，因此變大約 115 MB（#173）
- **test**: 整合測試改用多條資料庫連線，並行測試不再依序執行；以明確訊號取代固定等待（#172）
- **docs**: 測試與 CI 規格更新為目前的做法（#172）；補上寄信與補寄規則的說明（#171）

## 1.8.3 — 2026-12-23 — 修正後台圖片裁切

後台裁切圖片後，存檔的內容與裁切時看到的一致。

### 升級注意事項

- **資料庫**：沒有 migration；部署前仍先備份
- **退版**：可退回 v1.8.2 映像，不需還原資料庫
- **環境變數**：沒有新的項目
- **已上傳的圖片**：不會自動修正；之前以「自由」比例上傳而變形的圖片需要重新上傳

### 問題修復 (fix)

- **admin**: 裁切圖片選「自由」時，輸出改為與裁切框相同的 4:3（1200×900），圖片不再被橫向拉寬；
  縮放下限改為 1 倍，避免存檔範圍與畫面不同（#161）

### 依賴與維護 (chore)

- **deps**: 圖片裁切套件 `react-easy-crop` 升級至 6，裁切途中改變視窗大小時，選取的位置不再偏移（#160）
- **test**: 新增檢查裁切後圖片內容的 E2E（#160、#161）；`jest-dom` 升級至 8（#159）
- **ci**: 升級 `setup-node`、`cache` 與 `login-action`（#159）

## 1.8.2 — 2026-12-23 — 執行環境升級至 Node.js 26

維護版本：執行環境由 Node.js 22 升級至 26，支援期限由 2027-04-30 延長到 2029-04-30。網站功能不變。

### 升級注意事項

- **資料庫**：沒有 migration；部署前仍先備份
- **退版**：可退回 v1.8.1 映像，不需還原資料庫；以新版設定的密碼在舊版也能登入
- **環境變數**：沒有新的項目
- **本機開發**：需要 Node.js 26（版本見 `web/.nvmrc`），更新後重新執行 `npm ci` 與 `npx prisma generate`

### 依賴與維護 (chore)

- **node**: 映像、CI 與本機開發統一使用 Node.js 26，版本只由 `.nvmrc` 決定（#148）
- **deps**: `bcryptjs` 升級至 3，既有使用者不需重設密碼；後台編輯器圖示 `lucide-react` 升級至 1，
  「連結」圖示的造型略有不同（#151）
- **ci**: 升級建置映像的 GitHub Actions，並關閉新版預設的建置紀錄上傳，避免建置參數出現在公開附件（#150）
- **ci**: 必要檢查的名稱不再包含 Node.js 版本，日後升級不必修改 Ruleset（#148）

## 1.8.1 — 2026-12-23 — 站點名稱一致與依賴安全更新

電子報表單、信件與隱私權頁改用後台設定的站點名稱，並消除文章目錄所用套件的高風險弱點。

### 升級注意事項

- **資料庫**：1 個 migration，寄信工作新增可留空的站點名稱欄位，並替已產生過內容的寄信工作補上原本的名稱；
  部署前仍先備份
- **退版**：可退回 v1.8.0 映像，不需還原資料庫
- **環境變數**：沒有新的項目；寄件者名稱仍由 `NEWSLETTER_FROM_EMAIL` 決定

### 問題修復 (fix)

- **newsletter**: 訂閱表單、電子報信件與隱私權頁不再寫死「Lin Blog」，改用後台「網站設定」的站點名稱；
  沒有設定時顯示網域（#146）
- **toc**: 文章目錄改用 `htmlparser2` 解析，移除含高風險弱點的 `cheerio`；文章內容除了補上標題 ID，
  其餘原樣保留（#145）

### 依賴與維護 (chore)

- **deps**: 更新 `@google-cloud/storage`、`jszip`、編輯器圖片縮放等執行期套件，以及 React 型別、
  Playwright 與 Testing Library（#120、#123）
- **test**: 測試框架升級至 Vitest 5，Node 型別與正式環境一致（#136）
- **ci**: 更新 GitHub Actions；Prisma 與 Tailwind CSS 的大版本更新改為人工評估（#117、#118、#119、#135）

## 1.8.0 — 2026-12-22 — 可切換的編輯風版型、實戰案例與獨立頁面

新增「編輯風」首頁版型，可在後台預覽後再啟用。升級後預設仍是「經典」版型，訪客看到的版面不變。

### 升級注意事項

- **聯絡我頁面**：後台的「顯示聯絡區塊」改名為「發布聯絡我頁面」，並開始生效。已開啟此設定的網站，升級後
  `/contact` 會立即公開並顯示聯絡信箱；還不想公開時，升級前先關閉
- **資料庫**：4 個 migration，只新增資料表與欄位，不改動既有內容；部署前仍先備份
- **退版**：可退回 v1.7.0 映像，不需還原資料庫；退版期間實戰案例會被當成一般文章顯示
- **環境變數**：沒有新的項目

### 新增功能 (feat)

- **appearance**: 後台「外觀與首頁」可預覽、啟用與切回版型，立即生效，不需重新部署（#127）
- **appearance**: 編輯風首頁的區塊順序、文案、圖片、精選文章與導覽都可在後台調整（#130、#131）
- **categories**: 分類可標示「專業」或「生活」，生活文章只出現在編輯風首頁的「生活靈感」（#130）
- **posts**: 新增實戰案例類型與 `/cases`；案例不會出現在文章列表、分類、標籤、相關文章與 RSS（#128）
- **site-pages**: 新增可在後台編輯與發布的「合作邀約」，以及顯示聯絡方式的「聯絡我」（#129）

### 問題修復 (fix)

- **blog**: 分類與標籤頁顯示名稱而不是網址代稱，並設定瀏覽器分頁標題（#132）
- **contact**: 移除顯示「已收到」但沒有送出資料的聯絡表單（#129）
- **newsletter**: 訂閱說明不再寫死舊站名；預留人機驗證的高度，載入後不再推動版面（#131）
- **a11y**: 提高深色模式下文章標籤與日期的對比（#131）
- **db**: `schema.prisma` 與 migration 的外鍵行為一致（#125）

## 1.7.0 — 2026-12-22 — 公開頁快取、作者與品牌設定、電子報雙重確認

公開頁恢復快取，作者與品牌可在後台設定，電子報改為雙重確認。寄信功能預設關閉，升級後不會寄信。

### 升級注意事項

- **資料庫**：17 個 migration，部署前先備份。既有訂閱者會改為「待確認」並清除姓名，Email 與建立日期保留；
  寄信功能就緒前不會刪除這些申請
- **電子報**：部署前先在後台關閉「接受訂閱申請」。完整步驟見
  `docs/runbooks/newsletter-consent-lifecycle.md`
- **退版**：可退回 v1.6.1 映像，不需還原資料庫；但後台訂閱者清單會無法讀取（舊版要求姓名必填）
- **nginx**：需先套用 `nginx/conf.d/client-ip.conf`，否則所有訪客會共用限流額度（正式站已套用）
- **環境變數**：沒有新的必填項目；`RESEND_API_KEY` 與 `NEWSLETTER_*` 只在啟用寄信時需要
- **容器**：映像不再包含 `npm` 與 `npx`，容器內指令改用 `node` 執行

### 新增功能 (feat)

- **cache**: 首頁、文章、分類與標籤頁恢復快取，後台異動公開內容後立即更新（#102）
- **settings**: 後台可設定作者名稱、頭銜、頭像與品牌標誌，公開頁不再顯示寫死的名稱（#93）
- **newsletter**: 訂閱改為 Email 雙重確認，讀者可自行管理與取消；可先收集申請、暫不寄信（#80）
- **newsletter**: 新增寄信工作、每日與每月額度、有限重試、管理者測試與分批補寄，以及
  `subscribers:configure`、`subscribers:send` 權限（僅 ADMIN）（#80）

### 安全性 (security)

- **preview**: 登出或失去文章權限後，草稿預覽立即失效（#103）
- **rate-limit**: 限流與瀏覽統計改用 nginx 還原的訪客 IP，自填的來源標頭不再有效（#113）
- **api**: 公開文章 API 不再回傳作者的帳號資料（#93）
- **docker**: 移除執行階段映像內建的 npm，其隨附套件有可修補的弱點（#97）

### 問題修復 (fix)

- **posts**: RSS、匯出與後台列表不再出現已刪除的分類與標籤；復原後文章仍屬於原本的分類與標籤（#112）
- **slug**: 文章、分類與標籤共用同一套網址代稱檢查，並編碼所有文章連結；新增
  `scripts/check-slugs.js` 列出既有異常資料（#94）
- **editor**: 移除重複註冊的連結與底線功能（#99）
- **errors**: 補上先前沒有記錄的讀寫失敗；文章匯入遇到系統錯誤時改回 500，不再誤報 JSON 格式錯誤（#106）
- **admin**: 復原按鈕不會重複送出；手機版標題不再被選單按鈕遮住（#108）
- **pagination**: 頁碼超過總頁數時，所有列表都改讀最後一頁（#110）
- **install**: 移除綁定 Linux 的 Rollup 套件，macOS 可正常安裝（#57）

### 重構與依賴 (refactor / deps)

- **deps**: 升級 zod 4，更新 React、Tiptap、AWS SDK、Vitest 與 jsdom（#95、#97、#101、#105）
- **newsletter**: 讀取統一經過 `server-queries`，統計獨立為單一職責（#87）
- **links**: 文章、分類與標籤網址由 `postPath`、`categoryPath`、`tagPath` 產生（#110）

### 測試與 CI (test / ci)

- **security**: 每個 PR 檢查正式依賴的弱點，發布前掃描映像；Dependabot 每週檢查更新（#97）
- **ci**: 移除 PR 重複檢查、拆分單元測試環境並縮短 E2E 等待；安裝並確認中文字型（#92、#96、#100）
- **ci**: 檢查提交與 PR 格式、文件路徑與版本，並以 lint 擋下重複發生的錯誤
  （#104、#107、#110、#114）
- **test**: 以行為驗證取代原始碼比對；截圖比對可偵測文字消失（#98、#109）
- **docs**: 精簡代理說明，能由程式檢查的規則改為檢查（#111）

## 1.6.1 — 2026-12-22 — 安全修補：Next.js、sharp、next-auth 與 HTML 過濾

本版只更新有公開弱點的套件與執行環境，不含新功能，也沒有資料庫 migration。
PostgreSQL 映像更新另行部署。

### 安全性 (security)

- **deps**: Next.js 16.2.10 → 16.5.3、sharp 0.34.5 → 0.35.6、next-auth 4.24.14 → 4.24.15、
  sanitize-html 2.17.0 → 2.19.0、ua-parser-js 2.0.8 → 2.0.11；Next.js 與應用程式共用同一份 sharp
- **image**: 圖片最佳化端點只接受 `cdn.linstar.win`，不再接受任意 HTTPS 網域。
  封面與首頁主圖若使用其他網域會無法顯示，請先上傳到媒體庫；文章內文圖片不受影響
- **docker**: Node.js 映像固定為 `22.24.0-slim`

### 測試與 CI (test / ci)

- **test**: 新增圖片網域、單一 sharp 版本、Node.js 映像版本與實際圖片壓縮的回歸測試
- **e2e**: 固定 E2E 主機為 `ubuntu-24.04`，修正 Playwright 無法安裝系統套件

## 1.6.0 — 2026-07-21 — 後台管理能力擴充：活動審計、媒體引用防競態與文章排程發布

本版以後台管理為主軸，補齊營運所需的稽核與分析能力，並針對併行寫入的資料一致性做了系統性強化。
新增活動審計日誌、文章流量統計分析與媒體引用追蹤；導入 PostgreSQL Advisory Lock 機制，
使媒體軟刪除、文章寫入與站點設定寫入在交易內取得對應鎖，消除「引用檢查通過後才被刪除」類的競態。
後台 UX 全面重整，資料表統一為 `AdminTable`，並抽出共用的分頁溢位處理與 searchParams 正規化工具。

### 新增功能 (feat)

- **audit**: 後台活動審計日誌與安全稽核防護機制，含 `AuditEvent` 資料表遷移
- **analytics**: 文章流量統計分析與報表產出，調整領域模型與查詢實作
- **media**: 媒體庫上傳與引用追蹤；可序列化交易之刪除引用追蹤與併行防護
- **media**: 媒體篩選 SSOT 與一般 mime-type 前綴過濾；無高確定性引用時軟刪除放行並改以人工確認對話框
- **posts**: 文章排程發布與資料庫儲存庫效能優化；後台文章、分類標籤批次管理與查詢優化
- **posts**: 文章編輯表單支援失敗暫停自動儲存、站內導覽 dirty 攔截，以及歷史版本檢視與還原
- **security-admin**: 重構角色權限管理與依賴解析機制；後台 API 加強權限共用門檻
- **newsletter**: 通訊報訂閱者後台管理與匯出功能
- **infra**: 媒體引用防競態之 Advisory Lock 核心機制庫
- **media / posts / site-settings**: 於軟刪除、文章建立更新與站點設定寫入交易內取得對應 Advisory Lock
- **infra**: 媒體引用查詢擴充支援關於頁內容 `aboutContent`
- **admin**: 跨分頁站點設定單次儲存持久化
- **view**: `ConfirmationDialog` 開啟時限制 Tab 焦點循環於對話框內
- **components**: 後台共用 UI 元件與導覽結構
- **migration**: 新增活動審計日誌資料表與後台權限資料回填遷移（`backfill_admin_access_permission`）

### 問題修復 (fix)

- **analytics**: 修正 IPv6 位址遮罩行為，防止 Zero-compression 後外洩介面識別碼
- **media**: 寫入方取得共享鎖後重驗媒體引用存活，並原子重驗排程發布資格
- **domain / infra / newsletter**: 請求頁碼超過總頁數時夾限至最後一頁重新查詢，修正縮減後回傳空列表
- **admin**: `getApiErrorMessage` 在異常成功信封袋下不再回傳空訊息，避免丟失錯誤描述
- **admin**: 後台工作摘要面板限制為具 `posts:write` 權限者才顯示
- **api**: 文章匯入 API 新增 `mode` 參數 Runtime 驗證
- **controller**: 修正使用者管理表單請求中的競態條件與 disabled 狀態；分類標籤對話框失敗時仍正確關閉
- **view**: 修正後台刪除失敗的對話框關閉邏輯與更新角色時的身分草稿覆蓋問題
- **view**: 垃圾桶視圖下隱藏／停用精選狀態切換按鈕；版本還原成功與衝突重載時略過 beforeunload 攔截
- **infra**: 移除 `listForExport` 中冗餘的三元排序條件

### 重構與優化 (refactor)

- **view**: 後台資料表統一為 `AdminTable`，取代 `AdminDataTable`；移除冗餘 UI 元件並重構工作摘要元件
- **admin**: 後台管理頁面與 Client 渲染元件之 UX 體驗重整；首頁資訊面板與表單元件互動優化
- **admin**: 引入 searchParams 單值正規化工具，防止重複參數導致 Prisma 崩潰
- **admin**: 統一後台元件 API 回應處理，提升錯誤訊息提示品質
- **domain**: 抽取共用分頁溢位處理邏輯（`pagination-utils`）；`ADMIN_ACCESS_PERMISSION` 提取至 `domain/permissions.ts` 作為 SSOT
- **domain**: 移除未使用的 `InvalidPostStatusError` 與 `isEditablePost` 規則
- **infra**: 排程文章發布重構為單次原子批次更新
- **api**: 參數化抽離分類與標籤 PATCH 合併及復原路由邏輯
- **taxonomy**: 分類與標籤合併失敗時改拋 `ApiException`
- **perf(analytics)**: 儀表板統計數據庫查詢改為 `Promise.all` 平行處理

### 測試與維運 (test/ci/chore)

- **test**: 補齊 `until` 早於 `since` 的邊界測試與媒體引用鎖定的額外測試案例
- **test**: 修正與更新後台端到端測試，移除過時視覺測試
- **fix(e2e)**: 訂閱者分頁測試改以 `?pageSize=1` 取代單頁假設，並自行 seed 資料避免依賴環境殘留
- **test(unit)**: 修正 newsletter 成功訊息斷言的競態（flaky）
- **docs**: 新增前台與後台功能指南、權限與角色管理指南、維運腳本指南、程式碼與資料庫審查紀錄
- **docs**: 新增 `AdminTable` 與分頁溢位處理規範，更新 Docker 建置參數與 README 連結
- **chore**: 調整 `.gitignore` 忽略 GitNexus 索引與環境變數

## 1.5.0 — 2026-07-18 — 升級 Next.js 16 / React 19 並完成 react-hooks v6 規則清理

框架基線升級:Next.js 16.2.10(Turbopack 預設)、React 19.2.7、ESLint 9 Flat Config。
同步完成 react-hooks v6 新規則全部 14 處命中之重構(不改變可觀察行為),並移除升級期間的
warn 降級 override,lint gate 恢復上游 error 嚴格度。

### 新增功能 (feat)
- **deps**: 升級 Next.js 16.2.10 + React 19.2.7 與 ESLint 9 Flat Config

### 重構與優化 (refactor)
- **infra**: 主題與 hydration 狀態管理改為 `useSyncExternalStore`(SSR/hydration 契約不變)
- **view**: 前台導航與目錄元件消除多餘的 Effect 狀態同步
- **view**: 後台管理元件消除 Effect 並補上初始 fetch race guard
- **controller**: 後台分析事件查詢的預設時間推導抽為純函式

### 測試與維運 (test/ci/docs/chore)
- **ci**: PR 觸發之 Docker build 與 health smoke gate
- **test**: E2E h1 斷言改用 getByRole;新增 navbar 與 use-hydrated 行為測試
- **chore**: 移除 react-hooks 規則 warn 例外配置,恢復 eslint-config-next@16 預設嚴格度
- **docs**: 框架版本/ESLint 設定參照更新至 Next.js 16 基線;同步 ci-cd-pipeline 規格

## 1.4.9 — 2026-07-17 — 實作內容管線以統一消毒與渲染準備邏輯

實作內容管線 (Content Pipeline) 以統一內容消毒與渲染準備邏輯，重構現有用例，並於前台部落格及關於我頁面整合內容管線渲染策略。

### 新增功能 (feat)
- **content-pipeline**: 實作內容管線以統一消毒與渲染準備邏輯並重構用例
- **frontend**: 前台部落格與關於我頁面整合內容管線渲染策略

### 測試與維運 (test/ci/docs)
- **test**: 新增內容管線單元測試，並更新相關測試用例
- **spec**: 新增內容管線領域詞彙與更新渲染路徑規格描述

## 1.4.8 — 2026-07-14 — 新增「關於我」前台展示與後台編輯功能

實作「關於我」(About Me) 頁面與編輯功能。新增資料庫欄位遷移、API 路由、後台編輯表單與前台展示頁面，並補齊相關測試。

### 新增功能 (feat)
- **about**: 實作「關於我」設定與內容更新的領域邏輯、API 路由與單元測試
- **about**: 實作後台「關於我」編輯頁面、表單元件與前台展示頁面
- **about**: 整合前台導覽列與後台設定表單以支援關於我選項

### 重構與優化 (refactor)
- **editor**: 新增內容編輯器欄位共享元件，並抽離重構文章編輯器面板

### 測試與維運 (test)
- **test**: 新增關於我頁面之 E2E 測試與 API 單元測試

## 1.4.7 — 2026-07-14 — Newsletter CAPTCHA 失敗原因記錄

生產環境回報 newsletter 訂閱表單以有效輸入送出仍收到泛化 400 錯誤。診斷過程中發現
CAPTCHA 驗證失敗的具體原因（`not-configured`／`missing-token`／`provider-error`／
`invalid-token`／`hostname-mismatch`）從未被記錄，即使有完整 production log 存取權也
無法判斷根因。本版本補上該診斷缺口，不改變任何對外可見行為。

### 問題修復 (fix)
- **newsletter**: `subscribe()` 的 `SubscribeResult` 於 `captcha-failed` 狀態下攜帶具體
  `reason`；伺服器端日誌（`logSubscribeResult`）記錄該原因供診斷，用戶端回應仍維持同一則
  泛化 400 訊息不變，不對外洩漏設定細節

### 測試與維運 (test)
- **test**: 新增／更新 use-case、route observability 與 integration 測試，鎖定 `reason`
  正確傳遞且敏感欄位（token／email／IP）仍不進入日誌

## 1.4.6 — 2026-07-13 — E2E sharded 測試優化與 CI 診斷強化

優化 Playwright E2E 套件執行方式並強化 CI 環境的診斷與相依性管理，降低 CI 執行時間並提升失敗時的可觀察性。

### 測試與維運 (test/ci)
- **e2e**: 將 E2E 套件拆分為 3 個 shard 並平行執行，搭配 Playwright browser binary 快取
  （以實際安裝版本而非 semver range 作為 cache key）縮短 CI 執行時間
- **e2e**: 新增 `scroll-observation` helper 並重構多個 spec 以共用捲動觀察邏輯，移除
  `auth.setup.ts` 改用既有 `helpers/auth` 登入流程
- **ci**: E2E workflow 改用 Node 24 官方 cache action；限縮 Playwright 系統相依安裝範圍
  並於安裝前檢查 runner 相依是否齊備，避免每個 shard 重複執行完整安裝
- **test**: 新增 `optimization-contract` 與 `scroll-observation` 單元測試，鎖定 shard
  設定與捲動觀察行為的契約

## 1.4.5 — 2026-07-13 — 修復 reCAPTCHA render 競態與 sitemap 文章頁缺席

修復 2026-07-13 生產稽核證實的兩個缺陷：首頁與文章頁 Newsletter 訂閱表單的 reCAPTCHA
widget 因 Google `api.js` 兩段式載入競態而保持空白（訪客無法完成訂閱，P0）；`/sitemap.xml`
因 build 時靜態化加上靜默錯誤回退，永久只含 2 條 URL、所有文章頁缺席（傷害 SEO 收錄）。

### 問題修復 (fix)
- **recaptcha**: widget 僅在 `grecaptcha.render` 確實可呼叫後才渲染（`grecaptcha.ready()`
  佇列 + 有界輪詢備援 + 元件自持的 readiness deadline；script `load` 不再清除唯一的
  readiness timer）；render 呼叫失敗改走可恢復的「重新載入驗證」UI，消除空白 widget 的靜默失敗
- **recaptcha**: 以世代序號與 cleanup ref 使 retry/unmount 後的 stale ready/polling
  callback 失效，避免重複 render、卸載後改寫狀態或跨 instance 清除他人已成功的 widget
- **sitemap**: 加入 `force-dynamic`，改為請求時產生並收錄已發佈、未刪除、已到發佈時間的
  文章 URL（含 `lastModified`）；DB 不可用時回退基本頁面（HTTP 200）並記錄穩定事件碼，不輸出
  raw error/stack/DSN/secret，production canonical URL 不再落到 `example.com` placeholder

### 測試與維運 (test/docs)
- **test**: 新增 reCAPTCHA 兩段式載入、render 逾時、render 拋錯、retry/unmount stale
  callback 等韌性單元測試，以及 sitemap 收錄/可見性契約/DB 失敗安全回退/canonical host 測試
- **docs**: 新增 `docs/runbooks/sitemap-operability.md`（sitemap 收錄範圍界線與可運維性）

## 1.4.4 — 2026-07-12 — 修復首頁訂閱表單不可用（reCAPTCHA site key 供應鏈）

v1.4.3 production 首頁「訂閱電子報」區塊顯示「目前無法使用訂閱功能，請稍後再試」。
根因為 GitHub repo secret `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` 從未設定：CI 建置 image
時 build-arg 靜默解析為空字串並內嵌進 client bundle（`NEXT_PUBLIC_*` 為 build-time
內嵌，僅設伺服器 `.env` 對前端無效），觸發前端 fail-closed 降級。secret 已補設，
本版重建 image 使 site key 正確內嵌。

### CI 防護 (ci)
- **docker-build**: 新增 build secrets 完整性檢查——release tag 建置缺
  `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` / `NEXT_PUBLIC_SITE_URL` 即 fail、
  main/dispatch 建置僅警告，杜絕缺 secret 靜默建出降級 image

### 文件 (docs)
- **deploy**: 修正 reCAPTCHA site key 部署說明——明確區分 GitHub secret
  （build-time）與伺服器 `.env`（執行期），並新增 release 前 secret 檢查清單
- **knowledge**: 留存 v1.4.3 事故完整調查與修正方案
  （`docs/knowledge/newsletter-recaptcha-unavailable/`）

## 1.4.3 — 2026-07-12 — E2E 測試穩定性強化與 hydration 根因修復

修正 CI E2E 間歇性失敗的根因。最關鍵者為 ThemeProvider 以 mounted 條件切換 Fragment/Provider，
導致每次 hydration 後 body 以下整棵 SSR DOM 被靜默卸載重建（dev 與 production 皆然）——
除浪費 SSR 成果外，raw-html iframe 因此 detach/reattach 重載，E2E 互動跨越該時窗即以
「Unable to adopt element handle from a different document」隨機失敗。

### 修正 (fix)
- **theme**: ThemeProvider 無條件渲染 Context.Provider，hydration 後不再整頁 remount（根因）
- **raw-html**: iframe 高度回報改為握手機制——父頁面掛載後主動請求重報，修復 remount 消失後初始高度訊息丟失、iframe 高度卡在預設 600px 的衍生問題
- **navbar**: header 搜尋欄加上 hydration gate，避免 hydration 完成前的輸入遺失（同步修正 E2E 搜尋測試逾時）

### 測試優化 (test)
- **e2e**: 新增回歸鎖定——hydration 不得丟棄 SSR DOM、iframe 自動高度必須生效
- **e2e**: global setup 暖機 notFound() 路徑，避免 Next.js dev InvariantError 使草稿 404 測試誤判為 500
- **e2e**: ISR 文章頁與 newsletter 首次 API 命中改用事件等待並放寬冷編譯預算
- **e2e**: raw HTML 行動視覺基準改用固定尺寸 clip，消除 iframe 高度 ±2px 抖動造成的尺寸不符失敗

## 1.4.2 — 2026-07-12 — 提升 E2E 測試穩定性

優化 a11y E2E 測試中的 hydration 欄位檢查，提高測試在時序競爭下的穩定度。

### 測試優化 (test)
- **e2e**: 在焦點操作前等待欄位與按鈕啟用，防止 a11y 測試聚焦於未完成 hydration 的 SSR DOM

## 1.4.1 — 2026-07-12 — 修正搜尋與訂閱設定整合

優化 Newsletter 後台控制開關與 header 搜尋欄導覽狀態清理，並補齊權限佈建 migration 與部署先決條件說明。

### 新增功能 (feat)
- **admin**: 啟用後台站台設定中的 Newsletter 訂閱區塊顯示開關
- **navbar**: 於頁面切換或返回首頁時，自動同步與清空 header 搜尋欄的欄位值
- **migration**: 佈建 subscribers:view 訂閱者名單檢視權限以供後台存取

### 文件與規則 (docs/chore)
- **deploy**: 補充 Newsletter 啟用之 reCAPTCHA/env 先決條件與部署指引
- **config**: 導入 GitNexus 程式碼分析規則與引導

## 1.4.0 — 2026-07-11 — 讀者探索與訂閱

整合讀者探索、熱門文章、搜尋與電子報訂閱流程，並補齊 production release 所需的
資料庫 migration、E2E gate 與 immutable deployment 驗證。

### 新增功能 (feat)
- **reader**: 新增 discovery feed、搜尋、熱門文章與訂閱者管理流程
- **newsletter**: 新增 reCAPTCHA、限流、重複訂閱與退訂處理
- **post**: 支援原始 HTML、目錄與公開文章安全檢查

### Release 安全性 (chore)
- 補齊 `SiteSetting` schema reconciliation migration 與 DB contract test
- 部署腳本要求版本或 SHA image tag，並以容器 healthcheck 取代固定等待
- 啟用 PR/main 的 Playwright E2E workflow，保留失敗即阻擋的 gate

### 工具警告修復與文件同步 (chore/docs)
- `lint` script 由已棄用的 `next lint` 遷移至 ESLint CLI（`eslint src`，範圍與規則等效，CI job 名與 required status contexts 不變）
- 移除 `docker-compose.yml` obsolete 的 `version: "3.8"`
- `next.config.mjs` 設定 `outputFileTracingRoot`，消除多 lockfile workspace root 推斷警告
- `docs/deployment.md` CI/CD 觸發表對齊實際 workflows（含 `cd.yml` 停用狀態）並新增 branch protection API 403 替代驗證程序

## 1.3.3 — 2026-07-10 — CI 成本與 GitHub Actions runtime 優化

降低 CI 過度觸發與 post-merge 重複矩陣執行，升級 GitHub Actions runtime 至 node24（清除 Node 20 棄用警告），並將執行基準升至 Node 22。

### 持續整合 (ci)
- 為 `ci.yml` / `docker-build.yml` / `e2e.yml` 加上 `concurrency` 群組，取消同來源過時的 run
- 移除 `ci.yml` 的 `push:[main]` 觸發；合併後對 `main` 的驗證改由 `docker-build.yml` 的 `push` → `workflow_call` 提供，post-merge CI job 由 16 降為 8（加 `detect` 為 9）
- `docker-build.yml` 的 `push` 加上 `paths` 過濾（tag 豁免，release 一定建置）
- 新增 `detect` job，依 PR 目標分支條件化 Node 矩陣（PR→develop 單一 `[22]`；PR→main / push / workflow_call 維持 `[20,22]`）
- 升級 `actions/checkout@v7`、`actions/setup-node@v6`、`actions/upload-artifact@v7`（node24 runtime）
- 為三個 workflow 設定最小權限 `permissions: { contents: read }`，僅 docker build-push job 保留 `packages: write`

### 雜項 (chore)
- runtime 基準升至 Node 22：`web/Dockerfile` `node:22-slim`、新增 `.nvmrc`、`web/package.json` `engines.node ">=22 <25"`
- `e2e.yml` 的 Postgres service image 由 `postgres:15` 對齊 `postgres:16`
- 新增 CI 版本一致性檢查（斷言 `.nvmrc` / Dockerfile / `engines.node` / e2e postgres 宣告彼此相符）

## 1.3.2 — 2026-07-09 — 強化 Rich HTML 偵測與 Sanitizer 修正

本版本主要強化後台 WYSIWYG 編輯器在一般模式下被剝除自訂樣式時的風險警示，並修正 CSS `behavior:` 消毒時誤判 `scroll-behavior` 的問題。

### 新增功能 (feat)
- **view**: 後台文章編輯表單在一般模式偵測到 Rich HTML 時顯示警告橫幅與提供切換原始 HTML 的選項
- **post**: 支援在匯入文章的 Use Case 中識別與保留 `allowRawHtml` 屬性
- **infra**: 新增 `detectStrippedRichHtml` 輔助工具以判斷內容是否含有將被 WYSIWYG sanitizer 剝除的結構或 inline style

### 問題修復 (fix)
- **infra**: 修正 `stripDangerousCss` 中對 `behavior:` 的清理邏輯，確保保留現代瀏覽器支援的 `scroll-behavior` 屬性
