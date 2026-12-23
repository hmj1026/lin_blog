import { expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useStripSaveConfirmation } from "@/components/admin/use-strip-save-confirmation";

it("卸載時以未確認結束懸而未決的等待", async () => {
  const { result, unmount } = renderHook(() => useStripSaveConfirmation());
  let answer: Promise<boolean> | undefined;
  act(() => {
    answer = result.current.ask();
  });
  unmount();
  await expect(answer).resolves.toBe(false);
});

it("已在等待回答時，再次詢問直接回覆未確認", async () => {
  const { result, unmount } = renderHook(() => useStripSaveConfirmation());
  act(() => {
    void result.current.ask();
  });
  await expect(result.current.ask()).resolves.toBe(false);
  unmount();
});
