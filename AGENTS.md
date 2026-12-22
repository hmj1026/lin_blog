# Development Guidelines

## 🎯 Core Development Philosophy

1.  **Single Source of Truth (SSOT)**
    Ensure one authoritative implementation per concept. Extend existing logic; never duplicate. Adhere strictly to project structure.
2.  **Read First, Code Later**
    Use `Grep`/`Glob` to study existing patterns before coding. Plan first to prevent technical debt and avoid reinventing the wheel.
3.  **Simplicity & Clarity**
    **Clear intent > Clever code.** Follow SOLID (esp. SRP) and DRY. Choose the "boring," obvious solution. Avoid premature abstraction.
4.  **Incremental Execution**
    Decompose complex tasks (>3 steps). Commit small changes that always compile and pass tests. Follow the Implementation Plan.
5.  **Pragmatic Mindset**
    **Pragmatic > Dogmatic.** Adapt principles to reality. Base development on verifiable facts, not guesses (Anti-Hallucination).
6.  **Test-Driven (TDD)**
    Write tests first to guarantee correctness and robustness.

---

## 🔍 Task Execution Flow

Before writing code, execute this checklist sequentially:

### 1. Preparation & Exploration
*   [ ] **Confirm Principles**: Adhere to Core Development Philosophy.
*   [ ] **Analyze**: Fully understand requirements; ask if ambiguous.
*   [ ] **Search**: Use `rg` (ripgrep) or `fd` to find existing patterns or reusable code.

### 2. Planning (The Staging Strategy)
For complex tasks (>3 steps), create `IMPLEMENTATION_PLAN.md`:

```markdown
## Stage N: [Name]
- **Goal**: [Specific deliverable]
- **Criteria**: [Testable outcomes]
- **Tests**: [Specific test cases]
- **Status**: [Todo|In Progress|Done]
```
*   *Instruction*: Update status continuously. Delete file upon project completion.

### 3. Implementation Loop (TDD)
Execute strictly in this order:
1.  **Study**: Review similar existing code patterns again.
2.  **Red**: Write a failing test first.
3.  **Green**: Write **minimal** code to pass the test.
4.  **Refactor**: Optimize while keeping tests green.
5.  **Commit**: specific message linking to the Plan Stage.

### 4. Anti-Loop Protocol (When Stuck)
**CRITICAL**: If a specific issue fails **3 times**, STOP immediately. Do not brute force.

1.  **Document Failure**: List what was tried, specific errors, and hypothesis.
2.  **Research**: Find 2-3 alternative approaches from docs or similar internal code.
3.  **Pivot**:
    *   Simplify the problem (split it further).
    *   Change abstraction level.
    *   Switch architectural angle.

---

## ✍️ Coding & Technical Standards

### 1. General Principles
-   **Language**: Communicate strictly in **Traditional Chinese (正體中文)**.
-   **Consistency First**: Follow existing project patterns, naming conventions, and directory structures.
    *   *Action*: Before coding, find **3 similar features** to identify common patterns.
-   **Documentation**: Add PHPDoc/JSDoc for all new units. Comments must be concise and precise.

### 2. Architecture & Design
-   **Composition > Inheritance**: Prefer Dependency Injection.
-   **Explicit > Implicit**: Clear data flow; avoid hidden magic.
-   **Interfaces > Singletons**: Enhance testability and flexibility.
-   **Decision Framework**: When in doubt, prioritize:
    1.  **Testability**: Can it be easily verified?
    2.  **Readability**: Understandable in 6 months?
    3.  **Reversibility**: How hard is it to change later?

### 3. Error Handling
-   **Fail Fast**: Use descriptive error messages with context.
-   **No Silent Failures**: Never swallow exceptions without logging or handling.

---

## 🤖 Agent Execution Environment

### 1. Optimal Tool Selection
*   **Find Files**: `fd`
*   **Find Text**: `rg` (ripgrep)
*   **Select**: `fzf`
*   **JSON/YAML**: `jq` / `yq`
*   **Code Structure**: `ast-grep` (Check [manual](https://ast-grep.github.io/llms.txt))

### 2. Execution Strategy
-   **File I/O**: Read large files in chunks (e.g., `head`/`tail` or 250-line blocks).
-   **Tooling**: Use strictly existing build systems and linters. **Do not** introduce new external dependencies without strong justification.

---

## ✅ Quality Assurance & "Definition of Done"

### 1. The Commit Checklist
Every commit must:
1.  [ ] **Compile** successfully.
2.  [ ] **Pass** all existing tests (Never disable/bypass tests).
3.  [ ] **Include** tests for new functionality (Red-Green-Refactor).
4.  [ ] **Lint**: No warnings/errors from project formatters.
5.  [ ] **Message**: Explain "why", linking to the Implementation Plan.

### 2. Test Guidelines
-   Test **behavior**, not implementation details.
-   One assertion per test ideally.
-   **Deterministic**: Tests must not be flaky.

### 3. Critical Rules (NEVER / ALWAYS)
-   ⛔ **NEVER**: Use `--no-verify` or disable tests to fix CI.
-   ✅ **ALWAYS**: Self-review before committing. Stop after **3 failed attempts** to reassess the approach.

## 🔁 重複錯誤規則（Repeat-mistake rules）

被糾正時，在同一個變更修正錯誤並更新這張表。表內已有規則卻再犯，代表機制不夠：改用更高的層級（架構 → 型別 → lint／CI → 測試 → 文件）。錯誤已不可能發生時刪除該列。

| 規則 | 由什麼執行 |
|------|-----------|
| 分頁查詢用 `loadPage`，超過總頁數時改讀最後一頁 | `web/src/lib/pagination-utils.ts` 是唯一做法 |
| 文章、分類、標籤連結用 `postPath`、`categoryPath`、`tagPath` | `web/src/lib/utils/url.ts` 是唯一做法 |
| 後台操作按鈕用共用 `Button`，`onClick` 回傳該操作的 Promise，不可寫成 `void save()` | `Button` 自行忽略重複點擊；`web/tests/unit/components/ui/button.test.tsx` |
| E2E 比較多個元素的位置用 `readBoxes` | `web/tests/e2e/helpers/layout.ts` 是唯一做法 |
| 文件寫的路徑、npm 指令與框架版本須與程式相符；TODO 須附議題編號 | `npm run check:repo`（本機的 `npm run check` 與 CI 相同） |
| 提交標題依 CONTRIBUTING.md 第 4 節；提交訊息與 PR 說明不加 AI 署名 | CI `Commit Messages`（`scripts/commit-check.mjs`） |
| 依賴方向（ADR-0003）；公開頁不讀登入狀態（ADR-0008） | `web/eslint.config.mjs` |
| 會改變公開內容的寫入，須呼叫 `revalidatePublicContent()` | 無自動檢查，審查時確認 |
| 描述 GitHub Ruleset、Cloudflare 或主機設定的文件，更新前先查詢實際設定 | 無自動檢查，審查時確認 |

# PROJECT KNOWLEDGE BASE

**Generated:** 2026-01-07
**Context**: Next.js 16 Blog System (Monorepo-style)

## OVERVIEW
Modern blog system using Next.js 16 App Router, PostgreSQL (Prisma), and Clean Architecture/DDD.
Features RBAC, dual-runner testing (Vitest/Playwright), and multi-provider storage.

## STRUCTURE
```
.
├── web/                  # Core Application (Next.js 16)
│   ├── src/modules/      # DDD Business Logic (Clean Arch)
│   ├── src/app/          # App Router (UI Layer)
│   └── tests/            # Vitest & Playwright Suite
├── docs/                 # Architecture & ADRs
├── nginx/                # Reverse Proxy Config
├── docker-compose.yml    # Production Deployment
└── openspec/             # Spec & Proposal System
```

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| **Frontend/Backend** | `web/` | All app code |
| **Business Logic** | `web/src/modules/` | Domain & Use Cases |
| **API Routes** | `web/src/app/api/` | REST Endpoints |
| **DB Schema** | `web/prisma/schema.prisma` | PostgreSQL Schema |
| **CI/CD** | `.github/workflows/` | GitHub Actions |
| **Specs/Proposals** | `openspec/` | RFCs & Changes |

## WORKFLOWS
- **Development**:
  1. `cp .env.example .env` (Root)
  2. `cd web && ln -sf ../.env .env` (Symlink)
  3. `web/scripts/init-admin.js` (First run)
- **Deployment**: `docker-compose up -d --build`

## CONVENTIONS
- **Env Vars**: Managed in root `.env`, symlinked to `web/`.
- **Architecture**: Strict Clean Architecture (UI -> App -> Domain).
- **No Global Go/PHP**: PHP in `node_modules` is ignored.

## COMMANDS
```bash
# Root
docker-compose up -d      # Start production stack

# Web Directory (cd web)
npm run dev              # Dev server
npm run db:push          # Sync Prisma schema
npm run test             # Unit tests (Vitest)
npm run test:e2e         # E2E tests (Playwright)
npm run check            # Lint + Typecheck + 文件與 TODO 檢查
```

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **lin_blog** (7807 symbols, 13493 relationships, 293 execution flows). Use the GitNexus MCP tools to understand code, assess impact, and navigate safely.

> If any GitNexus tool warns the index is stale, run `npx gitnexus analyze` in terminal first.

## Always Do

- **MUST run impact analysis before editing any symbol.** Before modifying a function, class, or method, run `gitnexus_impact({target: "symbolName", direction: "upstream"})` and report the blast radius (direct callers, affected processes, risk level) to the user.
- **MUST run `gitnexus_detect_changes()` before committing** to verify your changes only affect expected symbols and execution flows.
- **MUST warn the user** if impact analysis returns HIGH or CRITICAL risk before proceeding with edits.
- When exploring unfamiliar code, use `gitnexus_query({query: "concept"})` to find execution flows instead of grepping. It returns process-grouped results ranked by relevance.
- When you need full context on a specific symbol — callers, callees, which execution flows it participates in — use `gitnexus_context({name: "symbolName"})`.

## Never Do

- NEVER edit a function, class, or method without first running `gitnexus_impact` on it.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis.
- NEVER rename symbols with find-and-replace — use `gitnexus_rename` which understands the call graph.
- NEVER commit changes without running `gitnexus_detect_changes()` to check affected scope.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/lin_blog/context` | Codebase overview, check index freshness |
| `gitnexus://repo/lin_blog/clusters` | All functional areas |
| `gitnexus://repo/lin_blog/processes` | All execution flows |
| `gitnexus://repo/lin_blog/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
