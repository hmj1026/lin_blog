# web/

Lin Blog 的 Next.js 應用程式。所有 `npm`、`npx` 指令都在本目錄執行。

```bash
npm install
npm run dev      # http://localhost:3000
npm run check    # ESLint、型別與文件檢查
npm run test     # 單元測試
```

首次啟動前需要環境變數與資料庫，步驟見[本地開發指南](../docs/development.md)。

| 目錄 | 內容 |
|---|---|
| `src/app/` | App Router 頁面與 API |
| `src/components/` | React 元件 |
| `src/modules/` | 業務邏輯模組 |
| `src/lib/` | 共用工具 |
| `prisma/` | Schema、migration 與 seed |
| `scripts/` | 應用管理腳本 |
| `tests/` | 測試，規範見 [tests/AGENTS.md](tests/AGENTS.md) |

其他文件見[文件索引](../docs/README.md)。
