// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(process.cwd(), "../scripts/deploy.sh");

/** 以假指令執行部署腳本，只記錄呼叫順序；FAIL_ON 相符的指令會失敗。 */
const STUB = `#!/usr/bin/env bash
call="$(basename "$0") $*"
echo "$call" >> "$CALLS"
if [[ -n "\${FAIL_ON:-}" && "$call" == *"$FAIL_ON"* ]]; then exit 1; fi
case "$call" in
  *"{{.Config.Image}}"*) echo "ghcr.io/hmj1026/lin_blog:v1.0.0" ;;
  *"{{.State.Health.Status}}"*) echo healthy ;;
esac
`;

describe("deploy.sh", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "deploy-script-"));
    for (const name of ["docker", "docker-compose", "curl", "backup"]) {
      writeFileSync(path.join(dir, name), STUB);
      chmodSync(path.join(dir, name), 0o755);
    }
    writeFileSync(path.join(dir, "calls"), "");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function deploy(env: Record<string, string> = {}, script = SCRIPT, cwd = dir) {
    const calls = path.join(dir, "calls");
    const { status, stderr } = spawnSync("bash", [script], {
      cwd,
      encoding: "utf8",
      env: {
        PATH: `${dir}:${process.env.PATH}`, HOME: dir, CALLS: calls, PROJECT_DIR: dir, NODE_ENV: "test",
        BLOG_IMAGE_TAG: "v1.1.0", BACKUP_SCRIPT: path.join(dir, "backup"), ...env,
      },
    });
    const log = readFileSync(calls, "utf8").trim().split("\n");
    const at = (text: string) => log.findIndex((line) => line.includes(text));
    return { status, stderr, at };
  }
  const START_APP = "docker-compose up -d --remove-orphans";

  it("依序下載、備份、停止服務、套用 migration，最後才啟動新版", () => {
    const { status, at } = deploy();
    expect(status).toBe(0);
    const order = ["docker pull", "backup", "docker-compose down", "docker-compose up -d postgres", "migrate deploy", START_APP, "curl"].map(at);
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("migration 失敗時不啟動新版，並指出如何恢復舊版", () => {
    const { status, stderr, at } = deploy({ FAIL_ON: "migrate deploy" });
    expect(status).not.toBe(0);
    expect(at(START_APP)).toBe(-1);
    expect(stderr).toContain("BLOG_IMAGE_TAG=v1.0.0 docker-compose up -d");
  });

  it.each([["下載", "docker pull"], ["備份", "backup"]])("%s失敗時不停止現有服務", (_name, command) => {
    const { status, at } = deploy({ FAIL_ON: command });
    expect(status).not.toBe(0);
    expect(at("docker-compose")).toBe(-1);
  });

  it.each([
    ["在腳本目錄以 ./ 執行", "host", "./deploy.sh"],
    ["由上層目錄以相對路徑執行", ".", "host/deploy.sh"],
  ])("%s時，使用同一目錄的備份腳本", (_name, cwd, command) => {
    const host = path.join(dir, "host");
    const project = path.join(host, "lin_blog");
    mkdirSync(project, { recursive: true });
    copyFileSync(SCRIPT, path.join(host, "deploy.sh"));
    writeFileSync(path.join(host, "backup-db.sh"), STUB);
    const { status, at } = deploy({ PROJECT_DIR: project, BACKUP_SCRIPT: "" }, command, path.join(dir, cwd));
    expect(status).toBe(0);
    expect(at("backup-db.sh")).toBeGreaterThan(-1);
  });

  it("可明確略過備份，用於資料庫未啟動時重新部署", () => {
    const { status, at } = deploy({ SKIP_BACKUP: "1" });
    expect(status).toBe(0);
    expect(at("backup")).toBe(-1);
  });

  it.each(["latest", "staging-" + "a".repeat(40)])("正式部署拒絕 %s", tag => {
    const { status, at } = deploy({ BLOG_IMAGE_TAG: tag });
    expect(status).not.toBe(0);
    expect(at("docker")).toBe(-1);
  });
});
