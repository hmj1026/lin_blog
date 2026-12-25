# ADR-0009: 內建兩種版型，由後台切換與預覽

## Status

已採納（2026-12，issue #82）。「只有兩種版型」與版型的儲存方式由 [ADR-0010](0010-site-layout-registry.md) 取代。

## Context

首頁要改版，但需要在正式站上先看過實際畫面才啟用，並能隨時切回。公開頁以 ISR 快取（ADR-0008），
版型預覽不能進共用快取；既有的草稿文章預覽只看 Next 的預覽模式與 `posts:write`。

## Decision

1. 程式內建「經典」與「編輯風」兩種版型，後台切換；不做可自由拖拉的頁面編輯器。沒有設定時為經典。
2. 版型存在 `SiteAppearance`，不放 `SiteSetting`：`GET /api/site-settings` 是公開的，會讓未啟用的版型外洩。
3. 公開頁一律由 `getActiveLayout()` 取得版型，並以根節點的 `data-site-layout` 套用配色。
4. 預覽沿用 Next 的預覽模式，另以 cookie 區分預覽的是文章或版型，各自逐次驗權：
   文章需 `posts:write`，版型需 `settings:manage`。未進入預覽模式時不讀 cookie 與登入狀態。
5. 讀不到版型時拋錯，不回退成預設版型（ADR-0008 第 5 點）。

## Consequences

- 切換版型不需部署，經 `revalidatePublicContent()` 讓所有公開頁立即失效。
- 畫面異動要顧及兩種版型的手機版、深色模式與測試；新版型穩定後應另行決定是否移除經典版型。
- 新增其他類型的預覽時，在 `draft-preview.ts` 登記自己的 cookie 與權限，不可共用既有項目。
- 退版到沒有 `SiteAppearance` 的版本時，網站回到經典版型，資料表保留不影響舊版。

## Alternatives

| 方案 | 不採用原因 |
|---|---|
| 直接取代舊版首頁 | 無法在正式站預先比較，也不能立即切回 |
| 頁面編輯器 | 開發與維護成本遠高於需求 |
| 版型與草稿共用同一個預覽授權 | 預覽版型時會一併顯示未發布文章 |
