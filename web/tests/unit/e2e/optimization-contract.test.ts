import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const WEB_ROOT = path.resolve(__dirname, "../../..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");

/** Reads a web-root-relative source file used by the E2E execution contract. */
const readWebFile = (relativePath: string) =>
  readFileSync(path.join(WEB_ROOT, relativePath), "utf8");

/** Reads a repository-root-relative source file used by the CI contract. */
const readRepoFile = (relativePath: string) =>
  readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

describe("optimized E2E execution contract", () => {
  it("uses the Node.js 24 Playwright cache action", () => {
    const workflow = readRepoFile(".github/workflows/e2e.yml");

    // 固定到 commit SHA 後，以版本註記確認仍是 v5（Node.js 24），且沒有其他主版本
    const cacheUses = workflow.match(/uses: actions\/cache@.*/g) ?? [];

    expect(cacheUses).not.toHaveLength(0);
    for (const line of cacheUses) {
      expect(line).toMatch(/@[a-f0-9]{40} # v5\.\d+\.\d+$/);
    }
  });

  it("bounds and retries Chromium OS dependency installation", () => {
    const workflow = readRepoFile(".github/workflows/e2e.yml");

    // --dry-run 只列印命令並一律成功，用它當條件會略過安裝，使中文變成空白方框。
    expect(workflow).not.toContain("install-deps --dry-run");
    expect(workflow).toContain("fc-list :lang=zh");
    expect(workflow).toContain("for attempt in 1 2");
    expect(workflow).toContain(
      "timeout --kill-after=10s 180s npx playwright install-deps chromium",
    );
  });

  it("hides the Next.js dev indicator only in E2E runs", () => {
    expect(readWebFile("playwright.config.ts")).toContain('E2E_HIDE_DEV_INDICATOR: "1"');
    expect(readWebFile("next.config.mjs")).toContain(
      'process.env.E2E_HIDE_DEV_INDICATOR === "1" ? { devIndicators: false } : {}',
    );
  });

  it("ignores generated Playwright blob reports", () => {
    const gitignore = readWebFile(".gitignore");

    expect(gitignore).toContain("/blob-report");
  });

  it("captures screenshots only when a Playwright test fails", () => {
    const config = readWebFile("playwright.config.ts");

    expect(config).toContain('screenshot: "only-on-failure"');
  });

  it("always starts isolated E2E servers with the shared database seed command", () => {
    const config = readWebFile("playwright.config.ts");
    const noEmailConfig = readWebFile("playwright.newsletter-no-email.config.ts");

    expect(config).toContain("reuseExistingServer: false");
    expect(noEmailConfig).not.toContain('command: "npm run dev"');
  });

  it("waits for both discovery search inputs before checking interactivity", () => {
    const spec = readWebFile("tests/e2e/discovery-normal-post.spec.ts");

    expect(spec).toContain("await expect(searchInputs).toHaveCount(2)");
  });

  it("uses client-loaded subscriber data as the admin hydration signal", () => {
    const spec = readWebFile("tests/e2e/discovery-a11y.spec.ts");

    expect(spec).toContain("page.getByText(/共 \\d+ 筆已確認紀錄/)");
  });

  it("contains no permanently skipped image-upload placeholder", () => {
    const spec = readWebFile("tests/e2e/admin-posts.spec.ts");

    expect(spec).not.toContain('test.skip("在編輯器中可以上傳圖片"');
    expect(spec).not.toContain("TODO: 實作圖片上傳測試");
  });
});
