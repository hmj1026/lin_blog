// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(process.cwd(), "../scripts/backup-db.sh");

const DOCKER_STUB = `#!/usr/bin/env bash
case "$*" in
  ps*) echo blog_db ;;
  *"printenv POSTGRES_DB"*) echo lin_blog ;;
  *pg_dump*) if [[ -n "\${FAIL_DUMP:-}" ]]; then exit 1; fi; echo "-- dump" ;;
esac
`;

const modeOf = (file: string) => (statSync(file).mode & 0o777).toString(8);

describe("backup-db.sh", () => {
  let dir: string;
  let backups: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "backup-script-"));
    backups = path.join(dir, "backups");
    writeFileSync(path.join(dir, "docker"), DOCKER_STUB);
    chmodSync(path.join(dir, "docker"), 0o755);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** 以 cron 常見的 umask 022 執行，確認權限由腳本自己收緊。 */
  function backup(env: Record<string, string> = {}) {
    return spawnSync("bash", ["-c", 'umask 022; exec bash "$1"', "bash", SCRIPT], {
      encoding: "utf8",
      env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, NODE_ENV: "test", BACKUP_DIR: backups, ...env },
    });
  }

  /** 建立一份修正前留下、所有帳號都能讀取的檔案。 */
  function existing(name: string) {
    mkdirSync(backups, { recursive: true });
    const file = path.join(backups, name);
    writeFileSync(file, "old");
    chmodSync(file, 0o644);
    return file;
  }

  it("新建的備份目錄與檔案只有執行帳號能存取", () => {
    const { status, stderr } = backup();
    expect(stderr).toBe("");
    expect(status).toBe(0);
    const files = readdirSync(backups);
    expect(files).toHaveLength(1);
    const file = path.join(backups, files[0]!);
    expect(modeOf(backups)).toBe("700");
    expect(modeOf(file)).toBe("600");
    expect(gunzipSync(readFileSync(file)).toString()).toBe("-- dump\n");
  });

  it("收緊保留期內的既有備份，不更動目錄內的其他檔案", () => {
    const old = existing("lin_blog_20261225_030001.sql.gz");
    const other = existing("notes.txt");
    expect(backup().status).toBe(0);
    expect(existsSync(old)).toBe(true);
    expect(modeOf(old)).toBe("600");
    expect(modeOf(other)).toBe("644");
  });

  it("匯出失敗時仍收緊既有備份，並以失敗結束", () => {
    const old = existing("lin_blog_20261225_030001.sql.gz");
    expect(backup({ FAIL_DUMP: "1" }).status).not.toBe(0);
    expect(modeOf(old)).toBe("600");
  });
});
