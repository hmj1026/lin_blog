import { execFile } from "node:child_process";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.resolve(process.cwd(), "../scripts/run-maintenance.sh");
const SECRET = "maintenance-test-secret";

describe("run-maintenance.sh", () => {
  const requests: IncomingMessage[] = [];
  let status = 200;
  const server = createServer((request, response) => {
    requests.push(request);
    response.writeHead(status).end("{}");
  });

  afterEach(async () => {
    requests.length = 0;
    status = 200;
    await new Promise((resolve) => server.close(resolve));
  });

  /** 對本機伺服器執行腳本，回傳結束碼與輸出。 */
  async function run(env: Record<string, string>) {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    return new Promise<{ code: number; output: string }>((resolve) => {
      execFile("/bin/bash", [SCRIPT], { env: { PATH: process.env.PATH ?? "", LIN_BLOG_BASE_URL: baseUrl, ...env } as unknown as NodeJS.ProcessEnv }, (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr }));
    });
  }

  it("以 POST 呼叫維護端點，密鑰只放在 Authorization 標頭", async () => {
    const { code, output } = await run({ CRON_SECRET: SECRET });

    expect(code).toBe(0);
    expect(requests.map(({ method, url, headers }) => ({ method, url, authorization: headers.authorization }))).toEqual([
      { method: "POST", url: "/api/cron/publish-scheduled", authorization: `Bearer ${SECRET}` },
    ]);
    expect(output).not.toContain(SECRET);
  });

  it("端點拒絕時以失敗結束，讓排程紀錄看得到", async () => {
    status = 401;
    expect((await run({ CRON_SECRET: SECRET })).code).not.toBe(0);
  });

  it("沒有設定密鑰時不送出請求", async () => {
    expect((await run({})).code).not.toBe(0);
    expect(requests).toHaveLength(0);
  });
});
