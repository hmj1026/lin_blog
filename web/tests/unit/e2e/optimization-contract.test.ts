import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const WEB_ROOT = path.resolve(__dirname, "../../..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");

/** Reads a web-root-relative source file used by the E2E execution contract. */
const readWebFile = (relativePath: string) =>
  readFileSync(path.join(WEB_ROOT, relativePath), "utf8");

/** Reads a repository-root-relative source file used by the CI contract. */
const readRepoFile = (relativePath: string) =>
  readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

/** 以本機（非 CI）環境實際載入 Playwright 設定，檢查生效值而非原始碼文字。 */
async function loadPlaywrightConfigs() {
  vi.resetModules();
  vi.stubEnv("CI", "");
  vi.stubEnv("TEST_DATABASE_URL", "postgresql://contract:contract@localhost:5432/contract");
  // 設定檔會改寫 DATABASE_URL；先 stub，測試結束時才會還原。
  vi.stubEnv("DATABASE_URL", "postgresql://contract:contract@localhost:5432/contract");
  const base = (await import("../../../playwright.config")).default;
  const dev = (await import("../../../playwright.dev.config")).default;
  const noEmail = (await import("../../../playwright.newsletter-no-email.config")).default;
  const server = (config: typeof base) => [config.webServer].flat()[0]!;
  return { base, dev, baseServer: server(base), devServer: server(dev), noEmailServer: server(noEmail) };
}

/** 依指定的 E2E_HIDE_DEV_INDICATOR 值重新載入 Next.js 設定。 */
async function loadNextConfig(hideDevIndicator: string) {
  vi.resetModules();
  vi.stubEnv("E2E_HIDE_DEV_INDICATOR", hideDevIndicator);
  return (await import("../../../next.config.mjs")).default as { devIndicators?: unknown };
}

describe("optimized E2E execution contract", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses the Node.js 24 Playwright cache action", () => {
    const workflow = readRepoFile(".github/workflows/e2e.yml");

    // SHA 固定由 ci/continuous-checks.test.ts 驗證；這裡只確認版本不低於支援 Node.js 24 的 v5。
    const majors = [...workflow.matchAll(/uses: actions\/cache@\S+ # v(\d+)\./g)].map((m) => Number(m[1]));

    expect(majors).not.toHaveLength(0);
    for (const major of majors) expect(major).toBeGreaterThanOrEqual(5);
  });

  it("bounds and retries Chromium OS dependency installation", () => {
    const workflow = readRepoFile(".github/workflows/e2e.yml");

    // --dry-run 只列印命令並一律成功，用它當條件會略過安裝，使中文變成空白方框。
    expect(workflow).not.toContain("install-deps --dry-run");
    expect(workflow).toContain("fc-list :lang=zh");
    expect(workflow).toContain("for attempt in 1 2");
    // timeout 須以 root 執行，才能停掉 root 的 apt-get；否則它仍握著安裝鎖，重試必定失敗。
    expect(workflow).toContain(
      'sudo timeout --kill-after=10s 180s env "PATH=$PATH" npx --yes --ignore-scripts playwright@"$PLAYWRIGHT_VERSION" install-deps chromium',
    );
  });

  it("hides the Next.js dev indicator only in E2E runs", async () => {
    const { devServer } = await loadPlaywrightConfigs();

    expect(devServer.env?.E2E_HIDE_DEV_INDICATOR).toBe("1");
    expect((await loadNextConfig("1")).devIndicators).toBe(false);
    expect((await loadNextConfig("")).devIndicators).toBeUndefined();
  });

  it("ignores generated Playwright blob reports", () => {
    // git check-ignore 在路徑未被忽略時以非零結束，execFileSync 會拋錯。
    expect(() =>
      execFileSync("git", ["check-ignore", "--quiet", "--no-index", "blob-report/report.zip"], { cwd: WEB_ROOT }),
    ).not.toThrow();
  });

  it("captures screenshots only when a Playwright test fails", async () => {
    const { base } = await loadPlaywrightConfigs();

    expect(base.use?.screenshot).toBe("only-on-failure");
  });

  it("always starts isolated E2E servers with the shared database seed command", async () => {
    const { baseServer, devServer, noEmailServer } = await loadPlaywrightConfigs();

    expect(baseServer.reuseExistingServer).toBe(false);
    expect(noEmailServer.reuseExistingServer).toBe(false);
    expect(baseServer.command).toContain("npm run db:seed");
    expect(devServer.command).toContain("npm run db:seed");
    expect(noEmailServer.command).toBe(devServer.command);
  });

  it("正式建置與開發模式的案例互補，不漏跑也不重複", async () => {
    const { base, dev, baseServer, devServer } = await loadPlaywrightConfigs();

    expect(baseServer.command).toContain("npm run build && npm run start");
    expect(devServer.command).toContain("npm run dev");
    expect(base.grep).toBeUndefined();
    expect(dev.grepInvert).toBeUndefined();
    expect(dev.grep).toEqual(base.grepInvert);
    expect(dev.projects).toEqual(base.projects);
  });

  it("測試替身只出現在開發模式的設定", async () => {
    const { baseServer, devServer } = await loadPlaywrightConfigs();

    for (const flag of ["NEWSLETTER_CAPTCHA_TEST_DOUBLE", "DISCOVERY_FAULT_INJECTION", "E2E_DISABLE_API_RATE_LIMIT"]) {
      expect(baseServer.env).not.toHaveProperty(flag);
      expect(devServer.env).toHaveProperty(flag, "1");
    }
  });

  it("waits for both discovery search inputs before checking interactivity", () => {
    const spec = readWebFile("tests/e2e/discovery-normal-post.spec.ts");

    expect(spec).toContain("await expect(searchInputs).toHaveCount(2)");
  });

  it("以用戶端載入的訂閱關係資料判斷後台是否完成水合", () => {
    const spec = readWebFile("tests/e2e/discovery-a11y.spec.ts");

    expect(spec).toContain("page.getByText(/共 \\d+ 筆已確認紀錄/)");
  });

  it("E2E specs contain no unconditionally skipped or focused tests", () => {
    // 帶標題字串的 skip／only／fixme 是永久停用或聚焦；執行期條件式 skip 不在此限。
    const disabled = /\b(?:test|describe)(?:\.describe)?\.(?:skip|only|fixme)\(\s*["'`]/;
    const offenders = readdirSync(path.join(WEB_ROOT, "tests/e2e"))
      .filter((name) => name.endsWith(".spec.ts"))
      .filter((name) => disabled.test(readWebFile(`tests/e2e/${name}`)));

    expect(offenders).toEqual([]);
  });
});

describe("E2E 必要檢查", () => {
  it("每個指令的分片從 1 到分母都有，沒有漏跑的案例", () => {
    const shards = [...readRepoFile(".github/workflows/e2e.yml").matchAll(/script: "([^"]+)", shard: (\d+)\/(\d+) \}/g)];
    const scripts = Map.groupBy(shards, ([, script]) => script);

    expect([...scripts.keys()].sort()).toEqual(["test:e2e", "test:e2e:dev"]);
    for (const entries of scripts.values()) {
      expect(entries.map(([, , index, total]) => `${index}/${total}`))
        .toEqual(entries.map((_, index) => `${index + 1}/${entries.length}`));
    }
  });

  const merge = readRepoFile(".github/workflows/e2e.yml").split("\n  merge-reports:")[1];

  it("合併報告使用與分片相同的鎖定版 Playwright", () => {
    expect(merge).toContain("require('./package-lock.json').packages['node_modules/playwright'].version");
    expect(merge).toContain('playwright@"$version" merge-reports');
  });

  it("任一分片未成功時，必要檢查也失敗", () => {
    expect(merge).toContain("name: Merge Playwright reports");
    expect(merge).toContain("needs: [e2e]");
    expect(merge).toContain("if: always()");
    expect(merge).toMatch(/if: needs\.e2e\.result != 'success'\s+run: \|[^]*?exit 1/);
  });
});
