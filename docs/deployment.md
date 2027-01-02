# 部署指南

## 概述

本專案使用 GitHub Actions 自動建置 Docker image 並推送到 GitHub Container Registry (ghcr.io)，Linode 伺服器只需拉取預編譯的 image 即可快速部署。

## 架構流程

```
feature/fix → PR develop → release/vX.Y.Z → PR main → vX.Y.Z tag → CI/Docker Build → ghcr.io → Linode deploy → sync develop
```

### 分支模型與命名慣例

本專案採 git-flow-lite（`develop` 整合／`main` 發布／`release/vX.Y.Z` 發版分支）。以下分支前綴
為**文件慣例，非由 workflow 強制**（無 prefix 檢查、無 git-flow CLI 工具）：

| 分支前綴 | 從何切出 | 合併目標 | 用途 |
|----------|----------|----------|------|
| `feature/<topic>` | `develop` | PR → `develop` | 一般功能開發 |
| `fix/<topic>` | `develop` | PR → `develop` | 非緊急錯誤修正 |
| `hotfix/<topic>` | `main` | PR → `main`，release 後 sync 回 `develop` | 正式環境緊急修補 |
| `release/vX.Y.Z` | `develop`（版本 bump） | PR → `main` | 發版分支 |

- `feature/*`、`fix/*` 從 `develop` 切出，經 PR 回 `develop`(走 PR→develop 功能閘門:CI + E2E)。
- `hotfix/*` 從 `main` 切出、PR→`main`(走 release 閘門),合併並發布後需 sync 回 `develop`
  (與現行 release 後 `main → develop` 同步流程一致),避免修補在 `develop` 遺失。
- 完整 release／版本／tag 流程見根目錄 [release.md](../release.md)。

> [!NOTE]
> [測試環境](runbooks/staging-environment.md)依需要手動啟停。 正式環境依下方「快速更新」人工執行
> `/var/www/products/deploy.sh`，並指定 immutable `BLOG_IMAGE_TAG`。

> [!NOTE]
> **網域與反向代理**：正式站由**主機層 systemd nginx**（非容器內 nginx）反向代理到
> lin_blog 容器對外埠 `127.0.0.1:3100`。WordPress 下線後，apex `linstar.win` 與
> `nx.linstar.win` **兩個網址皆導向 lin_blog**。憑證為 Let's Encrypt wildcard
> `*.linstar.win`（Cloudflare DNS-01 自動續期）。nginx 設定範本見
> [`nginx/conf.d/blog.conf`](../nginx/conf.d/blog.conf)，實際檔案在伺服器
> `/etc/nginx/sites-available/nx-linstar-win`。
>
> **訪客 IP**：API 限流、訂閱限流與瀏覽統計都依 nginx 傳入的 `X-Real-IP` 辨識訪客，由
> [`nginx/conf.d/client-ip.conf`](../nginx/conf.d/client-ip.conf) 從 Cloudflare 的連線還原
> （伺服器路徑 `/etc/nginx/conf.d/lin-blog-client-ip.conf`）。**主機沒有載入這個檔案時，所有訪客會
> 以 Cloudflare 的位址共用限流額度。** 套用步驟：備份 `/etc/nginx` → 複製兩個檔案 →
> `sudo nginx -t` → `sudo systemctl reload nginx`。

> [!WARNING]
> **公開頁快取與 CDN（[ADR-0008](adr/0008-public-page-isr-and-invalidation.md)）**：正式站在
> Cloudflare 之後，目前 HTML 不在邊緣快取（`cf-cache-status: DYNAMIC`）。應用程式在內容異動時只能
> 清除自己的快取，清不到 CDN。**在沒有「內容異動時同步清除 CDN」之前，不可為 HTML 加上
> "Cache Everything" 規則。** 緊急清除應用程式快取：`docker restart blog_app`。

### CI/CD Workflows

| Workflow | 檔案 | 觸發條件 | 功能 |
|----------|------|----------|------|
| **CI** | `ci.yml` | PR to `main`·`develop`／`workflow_call`（**無** `push:[main]`，決策 C：main push 的驗證改由 `docker-build.yml` 呼叫本 workflow） | Lint、TypeScript、單元測試（分 3 片，合併後檢查涵蓋率）、PostgreSQL 整合測試、Build（Node.js 版本讀自 `web/.nvmrc`） |
| **E2E** | `e2e.yml` | PR to `main`·`develop`／手動觸發（`workflow_dispatch`）（**無** `push:[main]`：release PR 已跑過 E2E，push→main 重跑屬冗餘） | Playwright 端對端測試（PR→develop 功能閘門、PR→main release 閘門） |
| **Docker Build** | `docker-build.yml` | PR（依路徑驗證建置及啟動）／Push to `main`（paths 過濾：限 `web/**` 與相關 workflow 檔變更）／tag `v*.*.*`（tag push 不受 paths 過濾，release 必建置）／手動觸發（`workflow_dispatch`） | PR 僅驗證，其他事件須經 CI 通過才建置並推送映像 |
| **測試站映像** | `staging-image.yml` | 推送到 `develop` 且變更 `web/**` 或該流程檔，或手動觸發 | 以測試網址建置，不帶追蹤編號。掃描通過後只推送 `staging-<完整提交 SHA>`，依[測試環境手冊](runbooks/staging-environment.md)手動啟動 |

> [!NOTE]
> PR 由 `ci.yml` 單獨負責品質檢查。符合路徑的 PR 另由 `docker-build.yml` 建置本機映像並驗證啟動與健康狀態，不推送映像。
>
> 推送 main 或版本 tag、同一儲存庫的 main 回併 develop 時，只沿用本庫成功的 Docker push 流程中，由相同 SHA 的 `ci.yml` 實際完成的五項成功檢查（含 PostgreSQL 整合測試）。查無紀錄、API 錯誤或驗證不符均重跑完整 CI。依 [GitHub PR 事件語意](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request)，回併比對合併預覽的 `github.sha`，即使來源分支已通過，預覽 SHA 不同仍須重跑。PR 紀錄不能證明來源提交通過。
>
> **三種驗證階段別混淆**（成本核算時分開記，勿把仍存在的 image build 當成本變更已移除）：
> - **PR E2E**：`e2e.yml` 只在 PR→develop（功能閘門）與 PR→main（release 閘門）各跑一次；
>   merge 到 `main` 後**不再**重跑 E2E。
> - **path-matched main Docker CI**：符合 `web/**`／workflow paths 的 `main` push 觸發
>   `docker-build.yml`，其內部先以 `workflow_call` 呼叫 `ci.yml`（**無 E2E**）再建置一次 image。
>   僅改文件（未符 path filter）的 main push 會被略過，不重建、不重跑 CI，且此 skipped 不是失敗。
> - **tag Docker CI**：`v*.*.*` tag push **不評估 paths**，一定觸發一次 CI 查驗（**無 E2E**）＋ image build。
>   因此一次 release 可能同時有 main push 與 tag push 各建置一次 image，這是既有發布語意、非本變更移除的重複。

### 依賴與供應鏈檢查（issue #81）

- **依賴弱點**：`ci.yml` 的 `Production Dependency Audit` job 執行 `node scripts/audit-check.mjs`。未列例外的
  high／critical 公告、過期例外或 `pnpm audit` 失敗都會使 workflow 失敗（發布建置也會因此停止）；
  moderate 只列出。此 job 不套用 CI 沿用條件。例外寫在 `scripts/audit-exceptions.json`，需含套件、
  公告編號、理由、追蹤議題與到期日。
- **映像掃描**：`docker-build.yml` 在 PR 映像驗證與推送 GHCR 前執行 `scripts/scan-image.sh`。有修補版的
  CRITICAL 會中止，HIGH 列在 job summary；推送的就是掃描過的本機映像（`docker push`，不附 buildx
  provenance）。掃描器版本與 digest 寫在該腳本內，需手動更新。
- **Actions 固定**：第三方 `uses:` 一律固定完整 commit SHA 並以 `# vX.Y.Z` 註記。
- **版本更新**：`.github/dependabot.yml` 每週對 `develop` 開版本更新 PR（該檔需在預設分支才生效）。
- 執行階段映像不含 `npm`／`npx`／`pnpm`；容器內請以 `node` 執行（例如 `node node_modules/prisma/build/index.js`）。

---

## 🔒 Branch Protection / Ruleset 設定

`main` 受一個 **Ruleset「main」**（id `11401094`；`deletion` / `non_fast_forward` /
`required_status_checks` 三條規則）保護。**本 repo 沒有另外設定 classic Branch Protection**
（`gh api repos/{owner}/{repo}/branches/main/protection` 回 404 "Branch not protected"，
2026-07-14 以 repo 轉 public 後直接用 API 確認過，先前文件寫「同時受兩者保護」是誤判）——約束
一律只看這個 Ruleset，不必再另查 classic Branch Protection。目前規則不含 `pull_request`
類型，故「是否強制走 PR、禁止直接 `git push origin main`」實際上未被 Ruleset 規則列表明確
保證，日常操作仍請一律走 PR，但這不是 GitHub 端強制的，若要強制需額外新增 `pull_request` 規則
（本文件不預設已加，需要時再確認）。

> [!IMPORTANT]
> **踩雷重點：必要 status checks 的名稱必須與 CI 實際跑出來的一致。**
> 必要 check 共 6 個（2026-12-23 查詢 Ruleset 確認）：`Lint`、`Type Check`、`Unit Tests`、`Build`、
> `Integration Tests (PostgreSQL)`、`Merge Playwright reports`。名稱不含 Node.js 版本，
> 升級 Node.js 時不必改 Ruleset。名稱不符時，GitHub 會永遠等不再產生的 check，PR 卡在
> `"required status checks are expected"`、`mergeStateStatus: BLOCKED`，看起來像「一直在檢查」。
> **時序**：改了 job 名稱並合併進 `develop` 後，**下一個 release PR 建立時**必須同步更新 Ruleset。
> v1.4.5～v1.4.7 就是漏了這一步，三次 release PR 都只能以 `gh pr merge --admin` 合併。

檢查 / 修正 ruleset 必要 check（需 admin）：

```bash
# 看目前 ruleset 要求的 check 名
gh api repos/hmj1026/lin_blog/rulesets --jq '.[] | {id,name}'
gh api repos/hmj1026/lin_blog/rulesets/<id> \
  --jq '.rules[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context'
# 個人 repo 若無人可 approve，admin 可繞過合併：gh pr merge <PR> --admin --merge
```

### API 回應 403 時的替代驗證程序

> [!NOTE]
> repo 已於 2026-07-14 改為 public，目前 `gh api` 對 rulesets/branches endpoint 皆可直接查詢，
> 不會遇到本節描述的 403。本節保留作為「repo 若之後改回 private」時的備援程序。

若 `gh api repos/{owner}/{repo}/branches/main/protection` 因 GitHub 方案限制回傳 403
（classic branch protection API 在部分方案下不可讀），依序嘗試：

1. **改打 rulesets endpoint**：`gh api repos/{owner}/{repo}/rulesets`（該端點的方案限制與
   classic protection endpoint 不同，403 時未必也會擋 rulesets）。
   > [!NOTE]
   > 這個「未必」假設在 2026-07-14 實際發生過一次反例：private 狀態下兩個 endpoint **一起**
   > 403（見上方「事後補記」與 `streamline-ci-workflow-stages` change 4.1／4.2 紀錄），不能預期
   > rulesets endpoint 一定能繞開。此步驟仍值得先試，但失敗時不要停留，直接進第 2 步。
2. **GitHub UI 檢視**：至 Settings → Branches / Rules 人工檢視現有規則，並留下書面紀錄
   （或截圖）存證。
3. **匯出 ruleset JSON**：於 UI 匯出 ruleset 設定為 JSON，作為可比對、可留存的紀錄。

無論用哪一種方式取得結果，都必須將取得的必要 status check 名稱與 CI 實際 job 名比對，
確認為上方列出的六項，避免沿用舊名稱造成 PR 卡在 `BLOCKED`。API 因方案限制回傳
403 時不得視為驗證通過，必須改以 UI/export 由具權限者補齊證據。

---

## ⚡ 快速更新（日常操作）

當有新版本需要部署到伺服器時，執行以下一鍵腳本（版控來源為 repo 的 [`scripts/deploy.sh`](../scripts/deploy.sh)，部署至伺服器 `/var/www/products/deploy.sh`）。`BLOG_IMAGE_TAG` 必須指定版本或 commit SHA：

```bash
BLOG_IMAGE_TAG=vX.Y.Z /var/www/products/deploy.sh
```

> [!WARNING]
> `deploy.sh` 只會 `docker pull` **image**，不會更新伺服器上 `/var/www/products/lin_blog`
> 的 `docker-compose.yml` 本身。若這次發布有新增/修改 `docker-compose.yml` 的
> `environment:` 區塊（例如新的必要環境變數），部署前必須先在該目錄 `git pull`，
> 否則新變數不會傳進容器——`.env` 裡就算有值也沒用，因為 compose 檔根本沒有引用它的那行。
> 判斷方式：先 `git fetch`，再比對 `git log -1 --oneline docker-compose.yml`（本地最後
> 變更的 commit）與 `git log -1 --oneline origin/main -- docker-compose.yml`（遠端最後
> 變更的 commit）是否一致；不一致就代表本地落後，需 `git pull` 後才能部署。
> 下方「完整部署步驟 → 方式一」的 `deploy.sh` 一鍵指令也有此限制，操作前請一併檢查。
> 實際案例見下方「疑難排解」的 reCAPTCHA `not-configured` 事故。

部署前必須明確指定 immutable image tag（版本或 commit SHA），腳本會拒絕未設定及
`latest` 等 mutable tag：

```bash
BLOG_IMAGE_TAG=v1.4.0 /var/www/products/deploy.sh
```

這會完成：
1. 拉取指定 immutable Docker image
2. 備份資料庫到 `~/backups/lin_blog`；失敗就中止，現有服務不受影響。超過 14 天的舊檔只在下次部署時清除，需準時清除請另設[清理排程](../scripts/README.md#備份的保留與權限)
3. 停止服務，以新版 image 執行資料庫遷移
4. 遷移成功後啟動新版；失敗則不啟動，並顯示恢復舊版的指令
5. 健康檢查（`curl http://localhost:3100`）

停機時間從第 3 步到新版啟動完成。資料庫未啟動、無法備份時，可加上 `SKIP_BACKUP=1` 重新部署。

> 主機上的腳本不會隨 image 更新。`scripts/deploy.sh` 或 `scripts/backup-db.sh` 有變更時，須依[安裝維運腳本](#4-安裝維運腳本)重新複製，兩者放在同一目錄。

### Newsletter 訂閱功能先決條件（v1.4.x+）

訂閱表單採 reCAPTCHA fail-closed 設計：**未設定以下變數時，首頁／文章頁的
訂閱表單會呈「目前無法使用訂閱功能」的降級狀態**（此為 spec 既定行為，非故障）。

> [!IMPORTANT]
> `NEXT_PUBLIC_*` 變數是 **build-time 內嵌**進 client bundle 的：site key 必須設為
> GitHub repo secret（`gh secret set NEXT_PUBLIC_RECAPTCHA_SITE_KEY`）才會進入
> CI 建置的 image。**只設在伺服器 `.env` 再重啟容器對前端表單無效**
> （v1.4.3 首頁訂閱表單不可用即此根因，詳見
> `docs/knowledge/newsletter-recaptcha-unavailable/investigation.md`）。

```bash
# GitHub repo secret（build-time，進 client bundle；設定後需重建 image）
NEXT_PUBLIC_RECAPTCHA_SITE_KEY="<reCAPTCHA v2 site key>"   # 前端可見（公開值）

# .env（伺服器端執行期，設定後需重啟容器）
# NEXT_PUBLIC_RECAPTCHA_SITE_KEY 建議同步保留於 .env（compose build fallback），詳見「Newsletter 訂閱與 reCAPTCHA v2 部署」第 2 節
RECAPTCHA_SECRET_KEY="<reCAPTCHA v2 secret key>"           # 僅伺服器
RECAPTCHA_ALLOWED_HOSTNAMES="nx.linstar.win"               # 必填，允許的 hostname 白名單（逗號分隔，缺少即 fail closed）
```

升級部署後的人工作業：

1. 確認上述 reCAPTCHA env 已設定並重啟容器。
2. 首頁訂閱區塊預設隱藏（`showNewsletter` 預設 `false`）：管理者於
   **後台 → 電子報 → 訂閱服務設定** 勾選「接受訂閱申請」並儲存。
3. `subscribers:view` 權限由 migration 於 `migrate deploy` 自動佈建（冪等），
   既有登入工作階段會在下次請求自動刷新權限，無需重跑 `init-admin.js`。
4. 確認接案類型的表單欄位。要讓訪客從服務項目頁直接詢問，請在後台「邀約類型」確認至少一個啟用中的類型將「表單欄位」設為「接案」。

**舊示範文案的清除**：前台原本不顯示訂閱區塊的標題與說明，改由電子報頁編輯後會公開顯示。
舊版 `seed.ts` 寫入的示範文案寫著「每週兩封」，與訂閱同意聲明的「最多每週一次」矛盾，
因此 migration `20261225060100_clear_legacy_newsletter_copy` 會把與舊示範字串**完全相同**的
標題、說明各自清為空值（前台改用預設文字）。改過任何一個字的文案不動。這是「既有文案維持原值」的例外；
部署後請在電子報頁確認兩個欄位的內容。
站點設定的「變更紀錄」若還原到部署前的內容，會帶回舊示範文案；還原前請看差異。

---

### 合作聯絡上線步驟

部署後表單與通知都是關閉的。`/contact` 版面維持原樣，但沒有自訂標題時，預設標題由「聯絡我」變成「合作聯絡」。`inquiries:manage`、`exports:download` 與三個預設邀約類型由 `migrate deploy` 佈建，不需重跑 `init-admin.js`。

**所有後台寫入操作**（文章、分類、使用者、設定、媒體、合作聯絡等）都會檢查瀏覽器的 `Origin` 是否等於 `NEXT_PUBLIC_SITE_URL`，必須從該網域登入後台操作，其他網域一律回 403。這個值在建置時寫入映像，更改後需重新建置映像並部署。其他網域的後台入口可依[下方範例](#後台只從一個網域進入)在主機 nginx 轉址。

開啟表單前逐項確認：

1. reCAPTCHA 的 site key（build-time）、secret 與 `RECAPTCHA_ALLOWED_HOSTNAMES` 已設定，且允許的網域包含聯絡頁的網域（與 Newsletter 共用同一組）。
2. 排程維護工作有在執行（範例見 `ops/cron/lin-blog-maintenance.cron.example`）。到期清除只由這個工作執行；後台清單顯示最近一次清除時間。
3. 已確認 `/privacy` 的合作聯絡說明與 180 天保存期限，以及資料庫備份的保留週期是否可接受。

正式站查證紀錄（2026-12-25，v1.12.0）：

- reCAPTCHA：site key 與 secret 已設定；`linstar.win`、`www.linstar.win`、`nx.linstar.win` 在白名單內，Google 也接受這三個網域。
- 維護排程：每 5 分鐘執行一次，`failedJobs` 為空。到期聯絡的清除筆數不在回應中，失敗時 `failedJobs` 會出現 `inquiry-retention`。
- 寄信：尚未設定。不影響收件，新聯絡只在後台顯示，通知開關維持關閉。
- 備份：每日 03:00，保留 14 天；部署前另存一份在 `~/backups/lin_blog`。

開啟表單後以測試資料驗證收件、處理、刪除與還原，再視需要開啟通知：

- 寄信服務與電子報共用，由 `EMAIL_PROVIDER` 決定（`resend` 或 `cloudflare`，[設定方式](runbooks/newsletter-email-setup.md)）；寄件人為 `CONTACT_FROM_EMAIL`，未設定時用 `NEWSLETTER_FROM_EMAIL`。後台連結使用 `NEXT_PUBLIC_SITE_URL`。
- 管理通知信箱在「站點設定」，通知開關在「合作聯絡 → 表單設定」。
- `docker-compose.yml` 有新增 `CONTACT_*` 環境變數，部署前先同步該檔。

發生問題時關閉表單開關即可，已收到的資料仍可在後台處理。**優先用這個方式回退**：舊版程式沒有到期清除工作，退版期間已收到的聯絡資料超過 180 天也不會刪除。若非退版不可，退版期間須另行追蹤到期資料，並儘快升回。

## 🚀 完整部署步驟

### 0. Release 前檢查：build-time secrets

`NEXT_PUBLIC_*` 變數於 CI 建置時內嵌進 client bundle，缺失的 secret 會被靜默替換為
空字串。release 前用 `gh secret list` 核對以下清單（`docker-build.yml` 僅檢查
必要項：tag 建置缺少即 fail、main/dispatch 建置僅警告；選填項不檢查，缺少時
靜默內嵌為空字串）：

| Secret | 必要性 |
|--------|--------|
| `NEXT_PUBLIC_SITE_URL` | ✅ 必要 |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` | ✅ 必要（缺少時訂閱表單整體降級不可用） |
| `NEXT_PUBLIC_GA_ID` / `NEXT_PUBLIC_GTM_ID` / `NEXT_PUBLIC_FB_PIXEL_ID` | ❌ 選填（缺少時對應追蹤不啟用） |

### 1. Release：依 PR 驅動 Git Flow 發布

完整的分支、版本、tag、GitHub Release、image 與回併規範集中於根目錄
[release.md](../release.md)。本文件只保留部署端摘要，不再維護另一套 release 分支流程。

發布完成後，先確認版本 tag 的 Docker Build 已成功，再執行 immutable image 部署：

```bash
gh run list --workflow=docker-build.yml -L 5
gh run view <RUN_ID> --log-failed
```

### 2. 伺服器端更新

> ℹ️ 伺服器已停用 root 登入（`PermitRootLogin no`）、僅允許金鑰登入，SSH 使用者為 `paul`。

#### 方式一：使用部署腳本（推薦）

```bash
ssh paul@your-server-ip
BLOG_IMAGE_TAG=vX.Y.Z /var/www/products/deploy.sh
```

> [!WARNING]
> `deploy.sh` 只 `docker pull` image，不會更新 `/var/www/products/lin_blog` 的
> `docker-compose.yml`。若這次發布變更了 compose 檔的 `environment:` 區塊，執行前
> 先 `cd /var/www/products/lin_blog && git pull origin main`，詳見上方「⚡ 快速更新」
> 的同一則警告與下方「疑難排解」的 reCAPTCHA `not-configured` 事故。

#### 方式二：手動執行

```bash
# SSH 到伺服器
ssh paul@your-server-ip

# 拉取指定 immutable image
export BLOG_IMAGE_TAG=v1.4.0
docker pull "ghcr.io/hmj1026/lin_blog:${BLOG_IMAGE_TAG}"

# 進入專案目錄（實際部署路徑）
cd /var/www/products/lin_blog

# 若 docker-compose.yml 有變更（如新增 environment 變數），先同步：
git pull origin main

# 備份後停止服務，只先啟動資料庫（主機僅安裝 docker-compose v1）
BACKUP_DIR="$HOME/backups/lin_blog" bash /var/www/products/backup-db.sh
docker-compose down
docker-compose up -d postgres
docker-compose exec -T postgres pg_isready   # 顯示 accepting connections 才繼續

# 先執行資料庫遷移，成功後才啟動新版
docker-compose run --rm --no-deps -T blog node node_modules/prisma/build/index.js migrate deploy
docker-compose up -d --remove-orphans
```

### 3. 驗證部署

```bash
# 檢查容器狀態
docker ps | grep blog

# 查看即時日誌
docker logs -f blog_app

# 測試 API 回應
curl -I http://localhost:3100
```

---

## 📋 首次部署（伺服器設定）

### 1. 設定 GitHub Container Registry (ghcr.io)

> [!NOTE]
> ghcr.io 是 GitHub 內建的 Container Registry，無需額外註冊。
> GitHub Actions 會自動使用 `GITHUB_TOKEN` 推送 image，無需手動設定。

#### 1.1 建立 Personal Access Token（用於伺服器拉取）

1. 前往 GitHub → **Settings** → **Developer settings**
2. 點擊 **Personal access tokens** → **Tokens (classic)**
3. 點擊 **Generate new token (classic)**
4. 設定：
   - **Note**: `linode-docker-pull`
   - **Expiration**: 選擇適當期限或 No expiration
   - **Scopes**: 勾選 `read:packages`
5. 點擊 **Generate token** 並複製 token（只會顯示一次）

#### 1.2 在伺服器登入 ghcr.io

```bash
# 將 YOUR_TOKEN 替換為上一步複製的 token
# 將 YOUR_GITHUB_USERNAME 替換為您的 GitHub 使用者名稱
echo YOUR_TOKEN | docker login ghcr.io -u YOUR_GITHUB_USERNAME --password-stdin
```

驗證登入成功：
```bash
docker pull ghcr.io/hmj1026/lin_blog:v1.4.0
```

#### 1.3 查看已推送的 Images

推送成功後，可在以下位置查看：
- GitHub Repository → **Packages** 標籤頁
- 直接訪問：`https://github.com/hmj1026/lin_blog/pkgs/container/lin_blog`

### 2. Clone 專案並設定環境

```bash
cd /var/www/products
git clone https://github.com/hmj1026/lin_blog.git
cd lin_blog

# 確認使用 main 分支（如舊版使用 master 需切換）
git checkout main
git branch -u origin/main main

# 複製並編輯環境變數（可改由 docs/private 的機密備份還原，見搬遷手冊）
cp .env.example .env
nano .env
```

> ⚠️ **注意**：如果伺服器舊版本使用 `master` 分支，需要執行以下切換：
> ```bash
> git fetch origin
> git checkout main
> git branch -D master  # 刪除舊的 master 分支
> ```

### 3. 首次啟動

> ℹ️ 自 WordPress/n8n 下線後，`blog` 服務已改為僅使用內部 `blog_network`，**不再需要** 手動建立 `srl_shared_network` 外部網路（反向代理由主機層 nginx 直接連 `127.0.0.1:3100`）。

```bash
docker-compose up -d

# 執行資料庫遷移
docker exec blog_app node node_modules/prisma/build/index.js migrate deploy

# 初始化權限 / 角色 / 站台設定 / 預設分類（冪等，不建立使用者）
docker exec blog_app node scripts/init-admin.js

# 建立管理員帳號（密碼透過 ADMIN_PASSWORD 環境變數傳入）
ADMIN_PASSWORD='your-secure-password' docker exec -e ADMIN_PASSWORD -i blog_app \
  node scripts/create-user.js --email admin@example.com --name Admin --role ADMIN
```

### 4. 安裝維運腳本

部署腳本已納入版控，直接從 repo 複製到伺服器即可（內容見 [`scripts/deploy.sh`](../scripts/deploy.sh)）：

```bash
# 於 /var/www/products/lin_blog 內
sudo cp scripts/deploy.sh scripts/backup-db.sh \
        scripts/start-all-services.sh scripts/check-services.sh /var/www/products/
sudo chmod +x /var/www/products/{deploy,backup-db,start-all-services,check-services}.sh
```

其他維運腳本與 cron 安裝（含每日 DB 備份）說明見 [`scripts/README.md`](../scripts/README.md)。

---

## 🏷️ Image 標籤說明

| 標籤 | 說明 | 使用場景 |
|-----|------|---------|
| `vX.Y.Z` / `X.Y.Z` / `X.Y` | 版本 tag 建置（push `v*.*.*` tag 時由 CI 產生的 semver 標籤，如 `v1.2.0`/`1.2.0`/`1.2`） | 版本釋出、指定版本部署 / 回滾 |
| `<短 sha>` | 特定 commit（裸短 sha，如 `f08e7b7`；metadata `type=sha,prefix=` 無前綴） | 精準回滾 |

---

## 🔄 回滾操作

```bash
# 查看本機已有的 image 版本
docker images ghcr.io/hmj1026/lin_blog

# 回滾 / 部署到指定版本（版本 tag 或裸短 sha）——deploy.sh 會 pull + 備份 + migrate + 啟動 + 健檢
BLOG_IMAGE_TAG=v1.2.0 /var/www/products/deploy.sh
# 或指定 commit：BLOG_IMAGE_TAG=f08e7b7 /var/www/products/deploy.sh
```

回滾只換應用程式版本，不回滾資料庫：新增的 table、欄位與權限保留。`AuditEvent` 是稽核證據，移除會永久刪除紀錄，需先備份、人工核准並另寫演練過的 migration；不得在正式環境手動 `DROP TABLE` 或刪除 Prisma migration history。

### 退版到沒有行銷工具箱的版本（v1.20.0）

工具的資料表保留即可，舊版不讀取，升回後工具與內建試算器照舊。退版期間 `/tools` 與工具頁回應 404，導覽、首頁與網站地圖不列出工具箱；其他公開頁不受影響。

**換版本之前**，在「外觀與首頁」依序處理：

1. 在「版面圖片」移除「行銷工具箱頁首」的圖片。舊版有這張圖片時不能發布首頁。
2. 發布。之後不要留下未發布的首頁草稿：舊版對含工具箱導覽項目的草稿回「未知的導覽項目」，不能儲存也不能發布。

首頁的工具區塊與選單項目不必先關閉。

來不及處理就退版時，公開頁仍正常，在舊版後台處理：

- 有首頁草稿：按「捨棄草稿」，草稿中的修改會遺失。
- 按「發布」時畫面移到「版面圖片」並顯示「這個位置還不能使用，請移除圖片」：移除「行銷工具箱頁首」的圖片後再發布。

退版期間與升回後：

- **選單**：舊版發布過首頁後，工具箱導覽項目會移除；升回後到「導覽項目」重新勾選顯示並發布。
- **首頁區塊**：舊版只改動既有首頁區塊文字時，工具區塊的開啟狀態與挑選的工具保留；但在舊版編輯「專業服務」／「合作區塊」文字或主視覺／關於我焦點，會清掉已挑選的工具（升回後退回顯示最新 3 個，需重新挑選）。在舊版改過 V9 區塊的顯示或順序後，工具區塊會變成關閉；若切換「最新文章」開關時被擋下並顯示「版型「V9」的「行銷工具箱」區塊還不能使用，請關閉後再發布」，先調整任一 V9 區塊的顯示或順序再發布，升回後重新開啟工具區塊並重選工具。
- **頁首圖片**：移除過的圖片升回後重新設定。
- **圖片**：舊版刪除圖片時不檢查工具的引用，退版期間不要刪除工具使用的圖片。

### 退版到沒有合作選填欄位的版本（v1.17.0 以前）

新增的欄位保留即可，不需要轉換資料。舊版表單不收集、後台與匯出也不顯示選填欄位；已保存的內容不變，照常在 180 天到期時整筆清除，升回後恢復顯示。退版期間新增的邀約類型，升回後「表單欄位」為「無」，請到「邀約類型」選擇。

### 退回 v1.16.0 或更早的映像

1. 使用 `deploy.sh` 切換到舊版。腳本預設會先備份資料庫，請勿略過備份。
2. 切換完成後立刻執行以下 SQL，將「不合作」改為「封存」，並確認查詢結果為 **0 筆**。

```sql
UPDATE "ContactInquiry" SET status='ARCHIVED' WHERE status='DECLINED';
SELECT COUNT(*) FROM "ContactInquiry" WHERE status='DECLINED';
```

舊版不會寫入 `DECLINED`，先切換再轉換就不會漏掉新寫入的資料。兩步之間只有後台合作聯絡清單可能讀取失敗，公開網站不受影響。

**這項轉換無法自動還原。** 重新升版後須依備份辨識原本標為「不合作」的資料。

### 退版到沒有「未發布的變更」的版本

`PostDraft` 表保留即可，舊版程式不讀取。舊版看不到未發布的變更，儲存公開中的文章會直接公開。**換版本之前**：

1. 在文章與案例列表以「未發布的變更」篩選，逐篇發布或捨棄。垃圾桶中的文章也要處理：先復原，再發布或捨棄。未公開文章殘留的變更，在編輯頁按「捨棄殘留的變更」。
2. 在專案目錄確認結果為 0 筆：

   ```bash
   docker-compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT \"postId\" FROM \"PostDraft\";"'
   ```

無法先處理完時，變更仍留在資料庫，但退版期間須遵守：

- 不要刪除圖片：舊版不檢查變更引用的圖片，刪除後變更無法發布。
- 不要合併或刪除分類與標籤：舊版不檢查變更選用的項目，升回後發布可能換成其他項目或略過。
- 避免修改、下架有變更的文章。升回新版後，舊版改過的文章在發布變更時會要求確認，確認後以變更取代舊版期間的修改；已下架的文章會提示有殘留的變更。

### 退版到沒有多種圖片寬度的版本

`Upload` 的寬高欄位與已產生的各種寬度檔案保留即可，舊版不讀取，前台改為載入原圖。

### 退版到沒有「關於我」摘要與人物圖片的版本

新增的欄位保留即可。舊版不認得這些欄位，合作邀約也沒有草稿流程。

**換版本之前**：在「關於我」編輯頁發布或捨棄草稿。否則舊版儲存草稿時，草稿中的摘要、人物圖片與替代文字會遺失。合作邀約的草稿也一併發布或捨棄。

退版期間：

- 不要刪除圖片：舊版不檢查「關於我」的人物圖片，刪除後升回新版會顯示不出來。
- 合作邀約按「儲存」就立即公開，而且不會提醒有未發布的草稿。

### 退版到沒有「隱藏」分類用途的版本

舊版程式讀到「隱藏」用途會發生錯誤，**換版本之前**要先處理：

1. 在「分類管理」把用途為「隱藏」的分類改回「專業」並儲存。
2. 「垃圾桶」中的隱藏分類也要處理：先復原，改回「專業」，再刪除。
3. 在專案目錄確認結果為 0 筆：

   ```bash
   docker-compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT slug FROM \"Category\" WHERE purpose = '\''HIDDEN'\'';"'
   ```

舊代稱紀錄表 `SlugHistory` 保留即可，舊版程式不讀取。退版期間沒有 301 轉址，改掉的代稱也不會記錄；再升版後，退版前留下的舊紀錄可能不準。

### 退版到沒有案例統計期間與案例封面的版本（v1.17.0 以前）

新增的欄位保留即可，舊版不讀取也不改寫已發布內容的這些欄位。退版前後須知：

- **指標**：舊版只顯示各自有期間與口徑的公開指標，其餘隱藏，升回後恢復。舊版編輯這類案例時，須補齊或取消公開才能發布。
- **未發布的變更**：退版前與再升版前都先發布或捨棄，否則舊版會忽略或清空變更中的統計期間與案例封面。
- **圖片**：舊版刪除圖片時不檢查案例封面，退版期間不要刪除案例使用的圖片。

### 退版到沒有實戰案例欄位的版本

新增的產業表與文章、站點設定欄位保留即可。退版前須知：

- **首頁草稿**：草稿含「精選案例」區塊時，舊版可能無法發布首頁。退版前先發布或捨棄首頁草稿；退版期間若無法發布，捨棄草稿後重新編輯。
- **案例頁開關**：舊版不認得「顯示實戰案例頁」。已關閉的案例頁退版後，有已發布案例就會重新公開；不想公開時，退版前先把案例改回草稿。

### 退版到沒有手機版圖片的版本（v1.19.0）

手機版圖片與圖說寫在內文裡，資料庫不需處理。

- 舊版一律顯示桌機版圖片；圖說只在 V9 的案例、關於我與合作邀約顯示。
- **退版期間不要儲存含手機版圖片的內容**：舊版在視覺編輯模式重新儲存會永久移除手機版設定。
- **退版期間不要刪除手機版用的圖片**：設定被移除後，該圖不再算使用中，可以刪除。
- 含手機版圖片的固定頁面草稿在舊版可能無法發布；退版前先發布或捨棄。
- 舊版編輯器插入圖片後直接打字會取代圖片；固定頁面的發布確認也只列公開狀態與搜尋文字的改動。

### 退版到沒有版型編排與版面圖片的版本（v1.18.0 以前）

`SiteAppearance` 新增的欄位保留即可，舊版不讀取也不改寫。

- **換版本之前**先發布或捨棄首頁草稿：舊版會拒絕發布含版型欄位的草稿，儲存時會丟掉這些欄位。舊版發布時會顯示英文訊息 `Unrecognized keys: …`；改任一欄位重新儲存（版型修改會遺失）或捨棄草稿即可。
- **版型**：舊版顯示上一個舊版型。退版期間改選其他版型，升回後以該次選擇為準；改選後又切回同一個版型時，升回後會再顯示新版型。
- **圖片**：退版期間不要刪除版面圖片使用的媒體，舊版不檢查它的引用。
- **主視覺連結**：舊版後台只能編輯第一個連結；有兩個連結時，修改第一個後儲存會移除第二個。

### 退版到 v1.17.0 以前（沒有服務項目頁）

`SitePage` 新增的欄位與服務項目的草稿、變更紀錄保留即可，再升版後可繼續使用。退版期間 `/services` 回應 404，導覽與網站地圖不列出。

- **換版本之前**先發布或捨棄首頁草稿：舊版不認得草稿中的「服務項目」導覽，會拒絕儲存與發布。退版期間若無法發布，捨棄草稿後重新編輯。
- **換版本之前**先發布或捨棄服務項目草稿：舊版沒有編輯畫面，退版期間無法處理。
- **首頁導覽**：舊版會略過公開首頁中的「服務項目」，其他導覽不變。退版期間發布首頁會移除這個項目，再升版後須重新開啟。
- **圖片**：退版期間不要刪除服務項目的分享圖片，舊版不檢查它的引用。

### 新增 `PostDraft` 的 migration 中斷

`20261231105645_add_post_drafts` 只新增一張表，不改動既有資料。執行中斷後重跑若出現 `P3009`，代表資料庫留有未完成的紀錄，須先標記結果才能繼續。新版此時尚未啟動，表內沒有資料。

1. 在專案目錄查看表與外鍵是否已建立：

   ```bash
   docker-compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT to_regclass('\''\"PostDraft\"'\'') AS table_name, (SELECT COUNT(*) FROM pg_constraint WHERE conname = '\''PostDraft_postId_fkey'\'') AS foreign_keys;"'
   ```

2. 依結果擇一執行（`BLOG_IMAGE_TAG` 須為要部署的新版）：

   ```bash
   # 沒有表：標記為已復原，下一步會重新執行
   docker-compose run --rm --no-deps -T blog node node_modules/prisma/build/index.js migrate resolve --rolled-back 20261231105645_add_post_drafts

   # 表存在且外鍵為 1：標記為已套用
   docker-compose run --rm --no-deps -T blog node node_modules/prisma/build/index.js migrate resolve --applied 20261231105645_add_post_drafts
   ```

   表存在但外鍵為 0 時不要標記，先保留現況並查明原因。
3. 重新部署同一版本。`P3009` 訊息指出的若是其他 migration，不適用這裡的步驟。

### 從 v1.15.0 以後退版到 v1.14.0 以前

新增的欄位保留即可。**換版本之前**先發布或捨棄首頁草稿：舊版不認得草稿中的導覽、搜尋入口、社群連結與電子報開關，會拒絕發布。退版期間若無法發布，捨棄草稿後重新編輯。

---

## 🔧 監控與除錯

### 日誌查看

```bash
# 即時日誌
docker logs -f blog_app

# 最近 100 行
docker logs --tail 100 blog_app

# 特定時間範圍
docker logs --since 1h blog_app
```

### 進入容器

```bash
docker exec -it blog_app sh
```

### 資料庫操作

```bash
# 連接資料庫（角色/DB 名以容器內環境為準，此部署為 develop / lin_blog）
docker exec -it blog_db sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'

# 備份資料庫（一次性；每日自動備份請用 scripts/backup-db.sh + cron）
docker exec blog_db sh -c 'exec pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup_$(date +%Y%m%d).sql

# 還原資料庫（由備份檔還原到空庫）
cat backup_YYYYMMDD.sql | docker exec -i blog_db sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

### 容器狀態

```bash
# 查看資源使用
docker stats blog_app blog_db

# 檢查容器健康
docker inspect blog_app --format='{{.State.Health.Status}}'

# 查看 migration 狀態
docker exec blog_app node node_modules/prisma/build/index.js migrate status
```

---

## 📁 環境變數與 Docker 打包設定說明

本系統的環境變數分為 **「建置期 (Build-Time) 參數」** 與 **「執行期 (Run-Time) 參數」**。由於 Next.js 的架構特性，所有以 `NEXT_PUBLIC_` 開頭的變數都會在編譯時（`next build`）內嵌進前端的靜態 HTML/JS Bundle 中。因此，**在打包 Docker Image 時，必須正確傳入這些參數**，僅在容器啟動時於伺服器端設定 `.env` 對前端瀏覽器是無效的。

### 1. 參數分類說明

#### A. 建置期參數 (Build-Time Arguments)
在執行 `docker build` 或 CI 自動打包時，需透過 `--build-arg` 傳入。若使用 GitHub Actions 工作流，請將其設定於 GitHub Repository Secrets 中，CI 會在建置時自動讀取。

| 參數名稱 | 說明 | 必要性 | 預設值/格式 | 影響範圍 |
| :--- | :--- | :--- | :--- | :--- |
| `NEXT_PUBLIC_SITE_URL` | 網站的公開完整網址 | ✅ 必要 | `http://localhost:3000` | 前台與 SEO Sitemap 生成 |
| `NEXT_PUBLIC_UPLOAD_BASE_URL` | 媒體檔案的公開讀取 Base URL | ❌ 選填 | 留空（預設使用相對路徑） | 切換雲端 CDN (如 Cloudflare R2) 時使用 |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` | reCAPTCHA v2 「我不是機器人」 site key | ❌ 選填 | 留空（未設定時前台訂閱功能降級關閉） | 電子報訂閱元件的防護驗證 |
| `NEXT_PUBLIC_GA_ID` | Google Analytics 4 追蹤 ID | ❌ 選填 | 留空（未設定時不載入） | GA4 流量統計 |
| `NEXT_PUBLIC_GTM_ID` | Google Tag Manager 容器 ID | ❌ 選填 | 留空（未設定時不載入） | GTM 代碼管理 |
| `NEXT_PUBLIC_FB_PIXEL_ID` | Meta (Facebook) Pixel ID | ❌ 選填 | 留空（未設定時不載入） | 廣告受眾與成效追蹤 |
| `NEXT_PUBLIC_APP_ENV` | 應用程式部署環境 | ❌ 選填 | `production` | 前端環境判斷 |

#### B. 執行期參數 (Run-Time Environment Variables)
在容器啟動時設定（如寫入伺服器的 `.env` 或 `docker-compose.yml` 的 `environment` 段落中）。這些是機密金鑰或伺服器端連線資訊，**不需要**在打包 Image 時提供。

| 參數名稱 | 說明 | 必要性 | 預設值/格式 | 影響範圍 |
| :--- | :--- | :--- | :--- | :--- |
| `DATABASE_URL` | PostgreSQL 資料庫連線字串 | ✅ 必要 | `postgresql://user:pass@host:5432/db` | 資料庫讀寫（Prisma）。連線數以 `?connection_limit=` 設定，預設 10；資料庫要求 TLS 時須加 `sslmode=verify-full` |
| `NEXTAUTH_SECRET` | NextAuth 會話加密金鑰 | ✅ 必要 | 32 字元以上的隨機字串 | 後台登入 Session 安全 |
| `NEXTAUTH_URL` | 網站的內部/外部 URL（與 NextAuth 綁定）| ✅ 必要 | `http://localhost:3000` | OAuth 與會話跳轉 |
| `CRON_SECRET` | 排程觸發 API 的密鑰保護 | ✅ 必要 | 32 字元以上的隨機字串 | 文章自動排程發布安全 |
| `RECAPTCHA_SECRET_KEY` | reCAPTCHA v2 後端驗證私鑰 | ❌ 選填 | 僅與 site key 同時設定時生效 | 電子報訂閱防禦安全校驗 |
| `RECAPTCHA_ALLOWED_HOSTNAMES` | 允許接收訂閱的 Hostname 清單 | ❌ 選填 | 逗號分隔（如 `linstar.win`） | 電子報訂閱 Hostname 檢查 |
| `STORAGE_PROVIDER` | 媒體儲存體後端 | ❌ 選填 | `local` (可選 `local`, `s3`, `r2`, `gcs`) | 圖片與檔案儲存 |
| `GOOGLE_SERVICE_ACCOUNT_KEY_BASE64` | Google 服務帳戶金鑰（JSON 檔的 base64） | ❌ 選填 | 留空時後台顯示「尚未設定」 | 後台流量報表，設定見 [操作手冊](runbooks/google-traffic-reports.md) |
| `GA4_PROPERTY_ID` | GA4 資源編號 | ❌ 選填 | 純數字，不是 `G-` 開頭的評估 ID | 後台 GA4 報表 |
| `SEARCH_CONSOLE_SITE_URL` | Search Console 資源 | ❌ 選填 | `https://example.com/` 或 `sc-domain:example.com` | 後台搜尋字詞報表 |
| `BLOG_PORT` | Docker 容器對外對接埠 | ❌ 選填 | `3100` | Docker Compose 對外埠口 |
| `NEWSLETTER_RATE_LIMIT_WINDOW_SECONDS` | Newsletter 訂閱限流視窗 | ❌ 選填 | 秒，預設 `600` | 訂閱 API 防刷限流 |
| `NEWSLETTER_RATE_LIMIT_MAX` | Newsletter 訂閱限流視窗內最大請求數 | ❌ 選填 | 預設 `5` | 訂閱 API 防刷限流 |
| `CONTACT_FROM_EMAIL` | 合作聯絡通知的寄件人 | ❌ 選填 | 留空時沿用 `NEWSLETTER_FROM_EMAIL` | 新聯絡通知 |
| `CONTACT_RATE_LIMIT_WINDOW_SECONDS` | 合作聯絡限流視窗 | ❌ 選填 | 秒，預設 `600` | 聯絡 API 防刷限流 |
| `CONTACT_RATE_LIMIT_MAX` | 合作聯絡限流視窗內最大請求數 | ❌ 選填 | 預設 `5` | 聯絡 API 防刷限流 |
| `APP_REPLICA_COUNT` | 目前部署 replica 數 | ❌ 選填 | 預設 `1`（大於 1 時限流器需改用共享 store） | 系統部署規模 |
| `NEWSLETTER_SOURCE_HASH_SECRET` | 限流器來源雜湊用的 HMAC 密鑰 | ❌ 選填 | 留空時自動產生 per-process 隨機密鑰 | 限流安全性 |

完整範例見：[.env.example](../.env.example)

> [!WARNING]
> `NEWSLETTER_CAPTCHA_TEST_DOUBLE` 與 `NEXT_PUBLIC_RECAPTCHA_SITE_KEY=e2e-test` 僅供 Playwright E2E（`playwright.dev.config.ts` 的 `webServer.env`）使用，絕對不可設定於任何正式或 Staging 部署環境；`NODE_ENV=production` 執行時會強制忽略此測試雙身旗標。

---

### 2. 手動 Docker 打包與參數傳遞範例

如果您需要在本機或私有伺服器手動打包 Image，請特別注意以 `NEXT_PUBLIC_` 開頭的前端參數必須作為 `--build-arg` 在建置階段傳入，否則會被編譯為空值。以下是手動建置 Image 的完整指令範例：

```bash
# 於專案根目錄下執行（打包 web 子目錄）
docker build \
  --build-arg NEXT_PUBLIC_SITE_URL="https://yourblog.com" \
  --build-arg NEXT_PUBLIC_GA_ID="G-XXXXXXXXXX" \
  --build-arg NEXT_PUBLIC_GTM_ID="GTM-XXXXXXX" \
  --build-arg NEXT_PUBLIC_FB_PIXEL_ID="your-fb-pixel-id" \
  --build-arg NEXT_PUBLIC_RECAPTCHA_SITE_KEY="your-recaptcha-v2-site-key" \
  -t hmj1026/lin_blog:v1.5.0 ./web
```

*打包完成後，只需在伺服器部署該 Image，並將 `DATABASE_URL`、`NEXTAUTH_SECRET` 與 `RECAPTCHA_SECRET_KEY` 等「執行期參數」配置於伺服器的環境變數或 `.env` 檔案中，再啟動容器即可運作。*

---


## 📮 Newsletter 訂閱與 reCAPTCHA v2 部署

Double Opt-in 的備份、migration、Resend、隱私審閱、每 5 分鐘 Cron、驗證、啟用與
forward-fix 程序，以 [`runbooks/newsletter-consent-lifecycle.md`](runbooks/newsletter-consent-lifecycle.md)
為部署 SSOT。下列 reCAPTCHA 與限流說明作為環境設定補充；完成 runbook 全部阻斷條件前須保持
`showNewsletter=false`。

### 1. 申請 Google reCAPTCHA v2 金鑰

1. 前往 [Google reCAPTCHA Admin Console](https://www.google.com/recaptcha/admin)
2. 使用 Google 帳號登入，點擊「建立」或「新增網站」
3. 填入設定：
   - **標籤**：例如 `linstar.win Newsletter`
   - **reCAPTCHA 版本**：選擇「reCAPTCHA v2」
   - **reCAPTCHA v2 類型**：選擇「『我不是機器人』核取方塊（I'm not a robot Checkbox）」
   - **網域**：填入所有正式網域（本站為 `linstar.win`、`www.linstar.win`、`nx.linstar.win`）與 staging 網域；若需支援本機開發，同時新增 `localhost` 與 `127.0.0.1`
4. 點擊「提交」
5. 取得兩組金鑰：
   - **Site Key（公開）**：用於瀏覽器端訂閱表單，儲存於 `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`
   - **Secret Key（機密）**：用於伺服器驗證，**絕不可外流**，僅儲存於 `RECAPTCHA_SECRET_KEY`（server-only env）

### 2. 環境變數設定

分兩處設定——**site key 走 GitHub secret（build-time），其餘走伺服器 `.env`（執行期）**：

```bash
# (a) GitHub repo secret — build-time 內嵌進 client bundle，設定後需重建 image 才生效
gh secret set NEXT_PUBLIC_RECAPTCHA_SITE_KEY --repo hmj1026/lin_blog
```

伺服器根目錄 `.env`（設定後重啟容器）：

```bash
# reCAPTCHA v2 必要設定（伺服器驗證用；與上方 site key 三者缺一不可，否則驗證 fail closed）
NEXT_PUBLIC_RECAPTCHA_SITE_KEY="your-recaptcha-v2-site-key"  # 供 compose build fallback 與 SSR 一致性，仍建議同步設定
RECAPTCHA_SECRET_KEY="your-recaptcha-v2-secret-key"

# 允許的 hostname 清單（逗號分隔；必須與 Google Admin Console 設定的網域相符，
# 且必須涵蓋所有實際對外服務的網域——本站含 nx.linstar.win，缺漏會導致該網域訂閱 fail closed）
RECAPTCHA_ALLOWED_HOSTNAMES="linstar.win,www.linstar.win,nx.linstar.win"

# Newsletter 訂閱限流設定（可選，皆有預設值）
NEWSLETTER_RATE_LIMIT_WINDOW_SECONDS=600
NEWSLETTER_RATE_LIMIT_MAX=5
NEWSLETTER_SOURCE_HASH_SECRET="a-long-random-secret-string"  # 未設定時自動產生 per-process 隨機密鑰

# 部署 replica 數（預設 1；大於 1 時必須改用共享 store，應用啟動會 fail fast）
APP_REPLICA_COUNT=1
```

> [!NOTE]
> 完整環境變數範例與詳細說明見 [.env.example](../.env.example) 的「Newsletter / reCAPTCHA v2」區塊。

### 3. Fail-Closed 行為

系統設計遵循「fail-closed」原則，保護讀者隱私並防止濫用：

- **三個 reCAPTCHA 環境變數缺一不可**：若 `RECAPTCHA_SECRET_KEY`、`NEXT_PUBLIC_RECAPTCHA_SITE_KEY` 或 `RECAPTCHA_ALLOWED_HOSTNAMES` 任一缺少，伺服器驗證一律不寫入資料庫、回傳泛化錯誤「系統發生錯誤，請稍後再試」。
- **CAPTCHA token 缺少/無效/過期**：一律視作驗證失敗，回傳 400 + 泛化訊息，不揭露具體失敗原因。
- **Google reCAPTCHA provider 逾時或 5xx 錯誤**：Google 驗證服務耗時超過 5 秒或回傳 5xx 時，伺服器不寫入資料庫、回傳 500 泛化錯誤。系統不會以「跳過驗證」作為降級策略，全部拒絕。
- **Hostname 不符 Google 後台設定**：即使 token 有效，若其 hostname 與 `RECAPTCHA_ALLOWED_HOSTNAMES` 不符，伺服器拒絕寫入、回傳泛化錯誤。
- **首次與重複訂閱回應相同**：無論 Email 是否已存在，伺服器均回傳相同成功訊息，防止 Email 列舉攻擊。
- **Email 與狀態生命週期**：公開申請只收 Email；接受時固定回 `202` 並建立／維持 `PENDING`，必須透過信箱內 fragment 連結明確 POST 確認後才成為 `CONFIRMED`。姓名只在確認頁選填。
- **Email provider 設定缺漏**：`showNewsletter` 開啟時仍可在 CAPTCHA、限流及 DB 正常的前提下保存延後確認申請，固定回 `202`；不簽 token、不建立寄送工作、不呼叫 provider。新管理信申請仍需寄信開啟且設定完整，未就緒時回泛化 `503`；既有確認、管理與取消憑證不受寄信開關阻擋。

### 4. 訂閱專用限流

為防止濫用公開訂閱端點，系統實作 process-local 限流：

- **限流粒度**：依來源識別（HMAC-SHA256 雜湊，基於請求 IP；IPv6 以 /64 網段計算），每個時間視窗內允許最多 N 次訂閱請求。
- **預設設定**：視窗 600 秒、每視窗 5 次；可由 `NEWSLETTER_RATE_LIMIT_WINDOW_SECONDS` 與 `NEWSLETTER_RATE_LIMIT_MAX` 調整。
- **限流回應**：超過限制回傳 429 Too Many Requests + `Retry-After` header，且在呼叫 Google 與資料庫之前即短路（無網路成本）。
- **限流位置**：Process-local 實作，僅適用單一 replica；`APP_REPLICA_COUNT > 1` 時應用啟動會直接 fail fast 拒絕啟動，水平擴展前必須先改用共享 store（例如 Redis）。
- **來源雜湊金鑰**：`NEWSLETTER_SOURCE_HASH_SECRET` 用於避免低熵輸入（如 IPv4）被預先計算雜湊反查；未設定時會自動產生 per-process 隨機密鑰。

> [!IMPORTANT]
> 系統**不記錄原始 IP**，限流邏輯內部使用雜湊後的來源識別；日誌中僅出現遮罩後的 Email 識別碼和請求結果，不洩露個人資訊。

### 5. 停用與修復

provider、readiness 或寄送故障時先關閉 `newsletterEmailEnabled`；只有 acquisition 本身異常時才另關閉 `showNewsletter`。保留 confirm／manage／unsubscribe 讓既有讀者可完成確認或退出，
並依 lifecycle runbook 採 forward-fix。不得回復未確認即可寄送的舊語意、還原已清除姓名、直接
down migration 或修改 Prisma migration history。

---

## ☁️ CDN 與 Storage 設定（選用）

預設把媒體存在本機。改用 Cloudflare R2、S3 或 GCS 搭配 CDN 的步驟見 [Storage 指南](storage.md)。

## 🧯 疑難排解（實戰踩雷紀錄）

以下為 2026-07-05 Linode 資源整併 + 上線時實際遇到並解決的問題，日後部署可對照。

### PR 卡在「一直檢查中」/ `BLOCKED`
必要 status check 名稱與 CI 的 job 名稱不符。依上方 Branch Protection 段列出的六項修正 ruleset。個人 repo 無人 approve 時 `gh pr merge <PR> --admin --merge`。

### `deploy.sh` 報 `network ... has active endpoints`
`docker-compose down` 移不掉網路，因為有**孤兒容器**（早期手動建立、缺 compose 標籤，
compose 認不得所以沒停它）仍連在網路上。復原：

```bash
docker rm -f blog_app                    # 移除孤兒容器
cd /var/www/products/lin_blog
docker-compose up -d --remove-orphans    # paul 在 docker group，docker 指令免 sudo
docker exec blog_app node node_modules/prisma/build/index.js migrate deploy
```
之後容器由 compose 建立、帶正確標籤，後續 `deploy.sh` 不再發生。

### Newsletter 訂閱回 400、log 顯示 `"reason":"not-configured"`（2026-07-14）
發布 v1.4.7 並重新觸發訂閱仍失敗。`docker exec blog_app printenv | grep RECAPTCHA`
**完全沒有輸出**（不是空字串，是整個 key 都不存在）——代表容器啟動時這幾個變數
根本沒被 compose 傳進去。根因：伺服器上 `/var/www/products/lin_blog/docker-compose.yml`
是舊版，還沒 `git pull` 到把 `RECAPTCHA_SECRET_KEY` / `RECAPTCHA_ALLOWED_HOSTNAMES` /
`NEXT_PUBLIC_RECAPTCHA_SITE_KEY` 加進 `environment:` 區塊的那次 commit（`c26e32e`）。
`deploy.sh` 只 pull image、不會更新這份 compose 檔，所以光是「部署新版本」不會自動修正。

排查與修復：
```bash
cd /var/www/products/lin_blog
git log -1 --oneline docker-compose.yml              # 本地最後變更的 commit（僅供留存記錄，供事後比對）
git pull origin main                                 # 同步 compose 檔（不確定是否落後就直接拉，見上方 [!WARNING]）
grep -E '^(RECAPTCHA_SECRET_KEY|RECAPTCHA_ALLOWED_HOSTNAMES|NEXT_PUBLIC_RECAPTCHA_SITE_KEY)=' .env
BLOG_IMAGE_TAG=v1.4.7 /var/www/products/deploy.sh    # 重新部署讓新 compose 生效
docker exec blog_app printenv | grep RECAPTCHA        # 應看到三行皆非空
```
延伸：`NEXT_PUBLIC_RECAPTCHA_SITE_KEY` 屬 build-time 內嵌值，就算 `.env` 補上也不會
改變**現有 image**裡前端已編譯的值（見上方「Newsletter 訂閱功能先決條件」的
`[!IMPORTANT]` 說明）；只有伺服器端的 `RECAPTCHA_SECRET_KEY` / `RECAPTCHA_ALLOWED_HOSTNAMES`
能靠「補 `.env` + 重啟容器」解決，前提是 compose 檔本身要先同步到位。

### DB 備份/還原報 `role "blog_user" does not exist`
本部署的實際 PostgreSQL 角色是 **`develop`**（非 `.env.example` 預設的 `blog_user`），
且以既有 volume 為準。**一律用容器內環境變數展開角色**，勿硬填：

```bash
docker exec blog_db sh -c 'exec pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > backup.sql.gz
# 還原
gunzip -c backup.sql.gz | docker exec -i blog_db sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```
`scripts/backup-db.sh` 已內建此邏輯（自動偵測容器與角色）。

### 其他主機事實（正式機）
- 主機**僅安裝 `docker-compose` v1**（連字號），無 `docker compose` v2；所有指令用連字號版。
- 反向代理為**主機層 systemd nginx**（非容器），`apex linstar.win` 與 `nx.linstar.win`
  兩網域皆導向 lin_blog（`127.0.0.1:3100`）；後台登入走 `nx.linstar.win/admin`（`NEXTAUTH_URL`）。
- postgres 對外埠已綁 `127.0.0.1`（不曝露公網）。
- 每日 03:00 由 root cron 跑 `scripts/backup-db.sh` 自動備份到 `/var/backups/lin_blog`，保留 14 天；憑證由 certbot.timer 自動續期
  + `renewal-hooks/deploy/reload-nginx.sh` 續期後自動 reload nginx。
- 伺服器專屬細節（IP、機密、搬遷手冊）見 `docs/private/`（本機限定，未版控）。

### 後台只從一個網域進入

後台寫入只接受 `NEXT_PUBLIC_SITE_URL` 的網域（建置時寫入映像），`NEXTAUTH_URL` 也應使用同一個網域。多個網域導向同一個應用時，可在**其他網域**的 nginx `server` 區塊把 `/admin` 與 `/login` 以 302 轉到正式後台網域：

```nginx
# 放在「非正式後台網域」的 server 區塊；<後台網域> 換成 NEXT_PUBLIC_SITE_URL 的網域
location = /login  { return 302 https://<後台網域>$request_uri; }
location = /admin  { return 302 https://<後台網域>$request_uri; }
location ^~ /admin/ { return 302 https://<後台網域>$request_uri; }
```

這段設定須由管理者在主機上套用（`nginx -t` 通過後再 reload）；本專案不會自動部署它。套用前請先確認正式映像建置時的 `NEXT_PUBLIC_SITE_URL` 與後台實際使用的網域一致，正式後台網域的區塊不可加入這些轉址，否則會形成轉址迴圈。

## 🔗 延伸閱讀

- [Storage 指南](storage.md) - 媒體儲存與 CDN 設定
- [本地開發指南](development.md) - 開發環境與資料庫指令
- [CHANGELOG.md](../CHANGELOG.md) - 版本變更紀錄，發布時需手動更新，也是 Release notes 的來源
