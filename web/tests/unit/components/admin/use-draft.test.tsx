import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useDraft } from "@/components/admin/use-draft";

afterEach(() => vi.unstubAllGlobals());

it("保留儲存欄位與發布問題", async () => {
  const problems = [{ field: "items.0.text", message: "請填寫" }];
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ success: false, message: "錯誤", field: "name" }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ success: false, message: "錯誤", field: "slug", problems }, { status: 400 }));
  vi.stubGlobal("fetch", fetcher);
  const { result } = renderHook(() => useDraft({ url: "/api/tools/t/draft", content: {}, draft: null, publicRevision: 7 }));
  await act(async () => { await result.current.save(); });
  expect(result.current.failureField).toBe("name");
  await act(async () => { await result.current.publish(); });
  expect(result.current.actionErrorField).toBe("slug");
  expect(result.current.problems).toEqual(problems);
});
