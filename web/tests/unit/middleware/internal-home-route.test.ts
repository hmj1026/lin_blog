import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config, proxy } from "@/proxy";

vi.mock("@/env.auth", () => ({ authEnv: { NEXTAUTH_SECRET: "test" } }));

describe("首頁的內部路由", () => {
  it("proxy 會攔截 /home/*", () => {
    expect(config.matcher).toContain("/home/:path*");
  });

  it.each(["/home/index", "/home/other"])("直接請求 %s 改寫到不存在的路徑", async (path) => {
    const response = await proxy(new NextRequest(`http://localhost${path}`));

    const target = response.headers.get("x-middleware-rewrite");
    expect(target).not.toBeNull();
    expect(new URL(target!).pathname).toBe("/_internal-route");
  });
});
