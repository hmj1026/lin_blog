import { afterEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useAdminEntry } from "@/hooks/use-admin-entry";

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const respond = () => vi.fn(async () => Response.json({ success: true, data: { adminUser: { email: "a@b.c", roleName: "管理者" } } }));

it("一般頁面向私有 API 取得後台入口", async () => {
  vi.stubGlobal("fetch", respond());
  const { result } = renderHook(() => useAdminEntry());
  await waitFor(() => expect(result.current).toMatchObject({ email: "a@b.c" }));
});

it("草稿預覽呈現訪客畫面，不查詢後台入口", () => {
  const send = respond();
  vi.stubGlobal("fetch", send);
  window.history.replaceState(null, "", "/admin/preview/homepage");
  expect(renderHook(() => useAdminEntry()).result.current).toBeNull();
  expect(send).not.toHaveBeenCalled();
});
