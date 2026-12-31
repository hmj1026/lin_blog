import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/service-ids/route";
import { getSession } from "@/lib/auth";
import { servicesPageSchema } from "@/modules/site-pages/client";

vi.mock("@/lib/auth", () => ({ getSession: vi.fn() }));

const signIn = (...permissions: string[]) =>
  vi.mocked(getSession).mockResolvedValue({ user: { id: "u1", roleId: "r1", permissions: ["admin:access", ...permissions] } } as never);
const request = (origin = "http://localhost") => new Request("http://localhost/api/service-ids", { method: "POST", headers: { origin } });

beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost"));

it("有草稿權限時每次產生不同、可存入草稿的識別碼", async () => {
  signIn("pages:draft");
  const ids = await Promise.all([1, 2].map(async () => (await (await POST(request())).json()).data.id));
  expect(new Set(ids).size).toBe(2);
  const services = ids.map((id) => ({ id, name: "", summary: "", items: [], enabled: true }));
  expect(servicesPageSchema.parse({ services }).services.map(({ id }) => id)).toEqual(ids);
});

it("沒有草稿權限或非同源時拒絕", async () => {
  signIn("posts:write");
  expect((await POST(request())).status).toBe(403);
  signIn("pages:draft");
  expect((await POST(request("https://evil.example"))).status).toBe(403);
});
