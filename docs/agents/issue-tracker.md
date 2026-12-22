# Issue tracker: GitHub

議題存放於 `hmj1026/lin_blog` 的 GitHub Issues，使用 `gh` CLI 操作。
需求細節亦可能位於 `openspec/`；讀取議題時須沿連結查閱相關規格。

## 操作慣例

以下命令於儲存庫內執行；在其他目錄執行時加上
`--repo hmj1026/lin_blog`。

- 讀取：`gh issue view <number> --comments`。
- 讀取結構化資料：`gh issue view <number> --json number,title,body,labels,comments`。
- 列出：`gh issue list --state open --json number,title,body,labels`。
- 建立：`gh issue create --title "<title>" --body-file <file>`。
- 留言：`gh issue comment <number> --body-file <file>`。
- 加入標籤：`gh issue edit <number> --add-label "<label>"`。
- 移除標籤：`gh issue edit <number> --remove-label "<label>"`。
- 關閉：`gh issue close <number>`。

多行內容先寫入暫存檔，再使用 `--body-file` 傳入。
對外寫入須符合目前使用者授權範圍。

## 技能用語

- 「publish to the issue tracker」：建立 GitHub issue。
- 「fetch the relevant ticket」：讀取 issue 本文、標籤及留言。
- GitHub 的 issue 與 PR 共用編號；遇到不明確的 `#<number>`，
  先辨識其類型，PR 使用 `gh pr view` 與 `gh pr diff`。

## Pull requests as a triage surface

**PRs as a request surface: no.**
