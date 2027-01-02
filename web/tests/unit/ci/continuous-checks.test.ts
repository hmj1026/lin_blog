import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPOSITORY_ROOT = path.resolve(__dirname, "../../../..");

const readWorkflow = (name: string) =>
  readFileSync(path.join(REPOSITORY_ROOT, ".github/workflows", name), "utf8");

/** 取出 workflow 中單一 job 的內容（到下一個 job 或檔尾）。 */
const jobBlock = (workflow: string, id: string) =>
  workflow.split(new RegExp(`^  ${id}:\\n`, "m"))[1]?.split(/^  [A-Za-z0-9_-]+:\n/m)[0] ?? "";

describe("GitHub Actions 版本固定", () => {
  it.each(readdirSync(path.join(REPOSITORY_ROOT, ".github/workflows")))(
    "%s 的第三方 action 固定到完整 commit SHA 並註記版本",
    (name) => {
      const unpinned = readWorkflow(name)
        .split("\n")
        .filter((line) => /^\s*(- )?uses:/.test(line))
        .filter((line) => !/uses: \.\//.test(line))
        .filter((line) => !/uses: [\w./-]+@[a-f0-9]{40} # v\d+\.\d+\.\d+$/.test(line));

      expect(unpinned).toEqual([]);
    },
  );
});

describe("Node.js 版本只由 web/.nvmrc 決定", () => {
  it.each(["ci.yml", "e2e.yml"])("%s 的每個 setup-node 都讀 .nvmrc", (name) => {
    const workflow = readWorkflow(name);
    const setups = workflow.match(/uses: actions\/setup-node@/g) ?? [];

    expect(setups).not.toHaveLength(0);
    expect(workflow.match(/^ +node-version-file: web\/\.nvmrc$/gm)).toHaveLength(setups.length);
    expect(workflow).not.toMatch(/^ +node-version:/m);
  });

  it("main 的必要檢查名稱不含 Node 版本，升級時不必改 Ruleset", () => {
    expect(readWorkflow("ci.yml")).not.toMatch(/^    name: .*(Node \d|node-version)/m);
  });
});

describe("pnpm 版本一致", () => {
  it("套件宣告、映像與所有 workflow 安裝步驟使用相同版本", () => {
    const manifest = JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, "web/package.json"), "utf8")) as { packageManager?: string };
    const version = manifest.packageManager?.match(/^pnpm@(\d+\.\d+\.\d+)$/)?.[1];

    expect(version).toBeDefined();
    const dockerfile = readFileSync(path.join(REPOSITORY_ROOT, "web/Dockerfile"), "utf8");
    expect(dockerfile).toContain(`ARG PNPM_VERSION=${version}\n`);
    expect(dockerfile.match(/^ARG PNPM_VERSION=/gm)).toHaveLength(1);
    const workflows = readdirSync(path.join(REPOSITORY_ROOT, ".github/workflows"))
      .filter((name) => /uses: pnpm\/action-setup@/.test(readWorkflow(name)));
    expect(workflows.length).toBeGreaterThan(0);
    for (const name of workflows) {
      const workflow = readWorkflow(name);
      const blocks = workflow.split(/^      - /m).filter((block) => /uses: pnpm\/action-setup@/.test(block));
      const setups = workflow.match(/uses: pnpm\/action-setup@/g) ?? [];
      expect(setups.length).toBeGreaterThan(0);
      expect(blocks).toHaveLength(setups.length);
      const versions = blocks.flatMap((block) => [...block.matchAll(/^          version: (\S+)$/gm)].map((match) => match[1]));
      expect(versions).toHaveLength(setups.length);
      for (const block of blocks) {
        expect([...block.matchAll(/^          version: (\S+)$/gm)].map((match) => match[1])).toEqual([version]);
      }
    }
  });
});

describe("映像檔弱點掃描", () => {
  const workflow = readWorkflow("docker-build.yml");
  const scan = "bash scripts/scan-image.sh";

  it("PR 映像驗證在啟動服務前掃描", () => {
    const job = jobBlock(workflow, "pr-docker-verify");

    expect(job).toContain(scan);
    expect(job.indexOf(scan)).toBeLessThan(job.indexOf("docker compose -p"));
  });

  it("推送前掃描，且推送的就是掃描過的本機映像", () => {
    const job = jobBlock(workflow, "build-and-push");

    expect(job).toContain(scan);
    expect(job).not.toContain("push: true");
    expect(job).toContain("load: true");
    expect(job.indexOf(scan)).toBeLessThan(job.indexOf("docker push"));
    expect(job.match(/uses: docker\/build-push-action@/g)).toHaveLength(1);
  });

  it("不上傳建置紀錄：內含建置參數的值，而公開儲存庫的附件任何人都能下載", () => {
    expect(workflow).toMatch(/^  DOCKER_BUILD_RECORD_UPLOAD: "false"$/m);
  });

  it("掃描器映像以 digest 固定", () => {
    const script = readFileSync(path.join(REPOSITORY_ROOT, "scripts/scan-image.sh"), "utf8");

    expect(script).toMatch(/aquasec\/trivy:\d+\.\d+\.\d+@sha256:[a-f0-9]{64}/);
  });

  it("執行階段映像移除建置工具 npm", () => {
    const dockerfile = readFileSync(path.join(REPOSITORY_ROOT, "web/Dockerfile"), "utf8");
    const runner = dockerfile.split("FROM base AS runner")[1];

    const pnpmEnv = dockerfile.split("FROM base AS pnpm-env")[1]?.split(/^FROM /m)[0];

    expect(runner).toBeDefined();
    expect(runner).not.toContain("COPY --from=pnpm-env");
    expect(runner).toContain("rm -rf /usr/local/lib/node_modules/npm");
    expect(pnpmEnv).toMatch(/^ARG PNPM_INTEGRITY=sha512-/m);
    expect(pnpmEnv).toContain("--ignore-scripts");
  });
});

describe("提交訊息檢查", () => {
  it("取得完整歷史，否則無法分辨 PR 新增的提交", () => {
    expect(jobBlock(readWorkflow("ci.yml"), "commit-messages")).toContain("fetch-depth: 0");
  });
});

describe("正式環境依賴弱點檢查", () => {
  const job = jobBlock(readWorkflow("ci.yml"), "dependency-audit");

  it("以獨立名稱的 job 執行檢查與其測試", () => {
    expect(job).toContain("name: Production Dependency Audit");
    expect(job).toContain("node --test scripts/audit-check.test.mjs");
    expect(job).toContain("node scripts/audit-check.mjs");
  });

  it("公告會隨時間變動，沿用 CI 結果時仍須執行", () => {
    expect(job).not.toBe("");
    expect(job).not.toMatch(/^    (if|needs|continue-on-error):/m);
  });
});

describe("CI 平行化後的關卡", () => {
  const workflow = readWorkflow("ci.yml");

  it("發布依據 verified 確認所有必要檢查都成功", () => {
    const verified = jobBlock(workflow, "verified");
    const needsMatch = verified.match(/^    needs: \[([^\]]+)\]$/m);

    expect(needsMatch).not.toBeNull();
    expect(needsMatch?.[1].split(",").map((item) => item.trim())).toEqual([
      "detect",
      "lint",
      "type-check",
      "test",
      "integration-test",
      "build",
    ]);
    expect(verified).not.toMatch(/^    if:/m);
    expect(workflow).toContain("jobs.verified.outputs.passed == 'true'");
  });

  it("test job 名稱與失敗保護符合 main 必要檢查要求", () => {
    const testJob = jobBlock(workflow, "test");

    expect(testJob).toMatch(/^    name: Unit Tests$/m);
    expect(testJob).toContain("!cancelled()");
    expect(testJob).toMatch(/if: \$\{\{ always\(\) && needs\.test-shards\.result != 'success' \}\}\s+run: \|[^]*?exit 1/);
  });

  it("分片編號涵蓋 1..N 且與指令及名稱中的分母一致", () => {
    const shardsJob = jobBlock(workflow, "test-shards");
    const matrixMatch = shardsJob.match(/^        shard: \[([^\]]+)\]$/m);

    expect(matrixMatch).not.toBeNull();
    const shards = matrixMatch?.[1].split(",").map((item) => Number(item.trim())) ?? [];
    const total = shards.length;

    expect(shards).toEqual(Array.from({ length: total }, (_, index) => index + 1));
    expect(shardsJob).toContain(`--shard=\${{ matrix.shard }}/${total}`);
    expect(shardsJob).toContain(`name: Unit Tests (shard \${{ matrix.shard }}/${total})`);
  });
});
