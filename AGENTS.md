# Lin Blog

Next.js 部落格。程式都在 `web/`，`npm` 與 `npx` 指令也在那裡執行。對話、文件、註解與提交訊息使用正體中文。

提交前執行 `npx prisma generate`、`npm run check`、`npm run test`。

- 修改函式或類別前，先用 GitNexus 的 impact 查影響範圍，風險為 HIGH 或 CRITICAL 時告知使用者；改名用它的 rename；提交前用 detect-changes 確認只影響預期的範圍。
- 新增外部依賴前，先說明為何現有工具做不到。
- 同一個問題試三次仍失敗就停下，回報試過的做法、錯誤與替代方案。
- 資料以 `deletedAt` 軟刪除，讀取時排除已刪除的資料；公開頁以 `isReadablePost` 判斷文章能否顯示。
- 更新描述 GitHub Ruleset、Cloudflare 或主機設定的文件前，先查詢實際設定。
