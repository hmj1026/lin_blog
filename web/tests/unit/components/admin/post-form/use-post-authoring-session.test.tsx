import { logger } from "@/lib/logger";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PostFormData } from "@/components/admin/post-form/types";
import { usePostAuthoringSession } from "@/components/admin/post-form/use-post-authoring-session";
import { fetchMock, mockInitial } from "./fixtures";

const initial = {
  ...mockInitial,
  title: "原標題",
  slug: "original",
  excerpt: "原摘要",
  content: "<p>原文</p>",
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const savedAt = "2026-01-01T00:01:00.000Z";
const ok = (data: unknown = { updatedAt: savedAt }) => Response.json({ success: true, data });
const fail = (status: number, code?: string) => Response.json({ success: false, code, message: "儲存失敗" }, { status });
const payload = (index: number) => JSON.parse(fetchMock.mock.calls[index][1].body);

function renderSession(overrides: Partial<PostFormData> = {}) {
  const post = { ...initial, ...overrides };
  return renderHook(() => usePostAuthoringSession({ mode: "edit", postId: "p1", initial: post }));
}

// 一秒是停止輸入後的儲存間隔，也是每次重試前的等待時間。
const tick = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("usePostAuthoringSession", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createSession() {
    return renderHook(() => usePostAuthoringSession({ mode: "create", initial: mockInitial })).result;
  }

  it("立即產生代稱，停止輸入後採用建議並忽略過期回應", async () => {
    const result = createSession();
    let resolve!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; })).mockResolvedValueOnce(ok({ slug: "b-2" }));
    act(() => result.current.authoring.onTitleChange("Ａ"));
    expect(result.current.authoring.slug).toBe("a");
    await tick(399);
    expect(fetchMock).not.toHaveBeenCalled();
    await tick(1);
    act(() => result.current.authoring.onTitleChange("B"));
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    await tick(400);
    await act(async () => { resolve(ok({ slug: "a-2" })); });
    expect(result.current.authoring.slug).toBe("b-2");
    expect(result.current.authoring.slugAdjusted).toBe(true);
  });

  it("手動輸入相同值也停止，清空再改標題才恢復", async () => {
    const result = createSession();
    act(() => result.current.authoring.onTitleChange("A"));
    act(() => result.current.authoring.onSlugChange("a"));
    act(() => result.current.authoring.onTitleChange("B"));
    await tick(400);
    expect(result.current.authoring.slug).toBe("a");
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => result.current.authoring.onSlugChange(""));
    act(() => result.current.authoring.onTitleChange("C"));
    expect(result.current.authoring.slug).toBe("c");
  });

  it.each([0, 400])("輸入後 %i 毫秒儲存，等待同一筆建議並防止重複送出", async delay => {
    const { result } = renderHook(() => usePostAuthoringSession({
      mode: "create", initial: { ...initial, title: "", slug: "" },
    }));
    let finish!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>(done => { finish = done; })).mockResolvedValueOnce(ok());
    act(() => result.current.authoring.onTitleChange("私人標題"));
    await tick(delay);
    expect(fetchMock).toHaveBeenCalledTimes(delay ? 1 : 0);
    let saving!: Promise<boolean>;
    act(() => { saving = result.current.save(); });
    expect(result.current.saving).toBe(true);
    expect(await result.current.save()).toBe(false);
    await tick(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/posts/slug-suggestion");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(payload(0)).toEqual({ title: "私人標題" });
    await act(async () => { finish(ok({ slug: "私人標題-2" })); expect(await saving).toBe(true); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(payload(1).slug).toBe("私人標題-2");
    expect(result.current.authoring.slug).toBe("私人標題-2");
    expect(result.current.dirty).toBe(false);
    act(() => result.current.authoring.onTitleChange("B"));
    expect(result.current.authoring.slug).toBe("私人標題-2");
  });

  it.each([true, false])("等待儲存時改標題，採用最新代稱（手填 %s）", async manual => {
    const { result } = renderHook(() => usePostAuthoringSession({
      mode: "create", initial: { ...initial, title: "", slug: "" },
    }));
    let finish!: (response: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>(done => { finish = done; }));
    if (!manual) fetchMock.mockResolvedValueOnce(ok({ slug: "b-2" }));
    fetchMock.mockResolvedValueOnce(ok());
    act(() => result.current.authoring.onTitleChange("A"));
    let saving!: Promise<boolean>;
    act(() => { saving = result.current.save(); });
    act(() => {
      result.current.authoring.onTitleChange("B");
      if (manual) result.current.authoring.onSlugChange("custom");
    });
    await act(async () => { finish(ok({ slug: "a-2" })); await saving; });
    expect(fetchMock).toHaveBeenCalledTimes(manual ? 2 : 3);
    expect(payload(manual ? 1 : 2)).toMatchObject({ title: "B", slug: manual ? "custom" : "b-2" });
  });

  it("查詢失敗只記錄警告，保留本地代稱", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
    fetchMock.mockRejectedValueOnce(new Error("私人標題"));
    const result = createSession();
    act(() => result.current.authoring.onTitleChange("私人標題"));
    await tick(400);
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("私人標題");
    expect(result.current.authoring.slug).toBe("私人標題");
    expect(result.current.errorMessage).toBeNull();
    warn.mockRestore();
  });

  it("舊代稱可以保留，改名後即時與送出都檢查", async () => {
    const { result } = renderSession({ slug: "舊%" });
    expect(result.current.authoring.slugValidationError).toBeFalsy();
    act(() => result.current.authoring.onSlugChange("新%"));
    expect(result.current.authoring.slugValidationError).toContain("%");
    await act(async () => { expect(await result.current.save()).toBe(false); });
    expect(result.current.authoring.fieldError?.field).toBe("slug");
  });

  it.each(["SCHEDULED", "PUBLISHED"] as const)("切換至 %s 指出第一欄並列出所有問題", (status) => {
    const { result } = renderSession({ excerpt: "【待補】", content: "<p>&nbsp;</p>" });
    act(() => { result.current.settings.onStatusChange(status); });
    expect(result.current.authoring.fieldError?.field).toBe("excerpt");
    expect(result.current.validationSummary).toMatch(/摘要.*內容/);
    expect(result.current.settings.status).toBe("DRAFT");
  });

  it("伺服器拒絕清理後的內容時指向內容欄", async () => {
    fetchMock.mockResolvedValueOnce(fail(400, "PUBLISH_CONTENT"));
    const { result } = renderSession({ status: "PUBLISHED" });
    await act(async () => { await result.current.save(); });
    expect(result.current.authoring.fieldError).toEqual({ field: "content", message: "儲存失敗" });
  });

  it("手動驗證失敗後只在修改該欄位時清除錯誤，改回原值則不再需要儲存", async () => {
    const { result } = renderSession();
    act(() => result.current.authoring.onTitleChange(""));
    await tick();
    expect(result.current.authoring.fieldError).toBeNull();
    await act(async () => { expect(await result.current.save()).toBe(false); });
    expect(result.current.authoring.fieldError).toEqual({ field: "title", message: "請輸入標題" });
    act(() => result.current.authoring.onExcerptChange("新摘要"));
    expect(result.current.authoring.fieldError?.field).toBe("title");
    act(() => {
      result.current.authoring.onTitleChange(initial.title);
      result.current.authoring.onExcerptChange(initial.excerpt);
    });
    expect(result.current.authoring.fieldError).toBeNull();
    expect(result.current.dirty).toBe(false);
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("卸載時清除排程，已送出的請求則中止等待", async () => {
    const pending = renderSession();
    act(() => pending.result.current.authoring.onTitleChange("尚未送出"));
    pending.unmount();
    await tick();
    expect(fetchMock).not.toHaveBeenCalled();

    const response = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(response.promise);
    const active = renderSession();
    act(() => active.result.current.authoring.onTitleChange("送出中"));
    await tick();
    const { signal } = fetchMock.mock.calls[0][1];
    expect(signal.aborted).toBe(false);
    active.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => response.resolve(ok()));
  });

  it("請求期間繼續編輯，舊回應只確認送出當時的快照，下一次儲存沿用新版本時間", async () => {
    const first = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(first.promise).mockResolvedValueOnce(ok());
    const { result } = renderSession();
    expect(result.current.dirty).toBe(false);
    act(() => result.current.authoring.onTitleChange("新標題"));
    await tick();
    expect(result.current.saving).toBe(true);
    expect(payload(0)).toMatchObject({ title: "新標題", excerpt: "原摘要", updatedAt: initial.updatedAt });

    act(() => result.current.authoring.onExcerptChange("新摘要"));
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => first.resolve(ok()));
    expect(result.current.saving).toBe(false);
    expect(result.current.dirty).toBe(true);

    await tick();
    expect(payload(1)).toMatchObject({ title: "新標題", excerpt: "新摘要", updatedAt: savedAt });
    expect(result.current.dirty).toBe(false);
  });

  it("每次輸入重新計時，選擇發布後仍只自動儲存草稿，直到手動送出", async () => {
    fetchMock.mockImplementation(async () => ok());
    const { result } = renderSession();
    act(() => result.current.authoring.onTitleChange("第一版"));
    await tick(900);
    act(() => {
      result.current.authoring.onTitleChange("第二版");
      result.current.settings.onStatusChange("PUBLISHED");
    });
    await tick(999);
    expect(fetchMock).not.toHaveBeenCalled();
    await tick(1);
    expect(payload(0)).toMatchObject({ title: "第二版", status: "DRAFT" });
    expect(result.current.dirty).toBe(true);
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(async () => { expect(await result.current.save()).toBe(true); });
    expect(payload(1)).toMatchObject({ status: "PUBLISHED", updatedAt: savedAt });
    expect(result.current.dirty).toBe(false);
  });

  it("網路中斷和 5xx 會重試，連續三次失敗後暫停，手動儲存可恢復", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(fail(503)).mockResolvedValueOnce(fail(500)).mockResolvedValueOnce(ok());
    const { result } = renderSession();
    act(() => result.current.authoring.onTitleChange("待重試"));
    await tick();
    expect(result.current.errorMessage).toContain("無法連線");
    await tick(999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await tick();
    expect(result.current.errorMessage).toContain("自動儲存已暫停");
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.dirty).toBe(true);
    await act(async () => { expect(await result.current.save()).toBe(true); });
    expect(result.current.errorMessage).toBeNull();
    expect(result.current.dirty).toBe(false);
  });

  it.each([[400, undefined], [409, "MEDIA_DELETED"]] as const)(
    "遇到 %i（%s）不重送相同內容，修改後可再自動儲存",
    async (status, code) => {
      fetchMock.mockResolvedValueOnce(fail(status, code)).mockResolvedValueOnce(ok());
      const { result } = renderSession();
      act(() => result.current.settings.onCoverChange("old.jpg"));
      await tick();
      expect(result.current.conflict).toBe(false);
      expect(result.current.errorMessage).toContain("自動儲存已暫停");
      await tick();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      act(() => result.current.settings.onCoverChange("new.jpg"));
      await tick();
      expect(payload(1).coverImage).toBe("new.jpg");
      expect(result.current.dirty).toBe(false);
    },
  );

  it("409 版本衝突保留本機內容，繼續修改也不再自動儲存", async () => {
    fetchMock.mockResolvedValueOnce(fail(409, "VERSION_CONFLICT"));
    const { result } = renderSession();
    act(() => result.current.authoring.onTitleChange("本機版本"));
    await tick();
    expect(result.current.conflict).toBe(true);
    act(() => result.current.authoring.onExcerptChange("繼續修改"));
    await tick();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.authoring).toMatchObject({ title: "本機版本", excerpt: "繼續修改" });
    expect(result.current.dirty).toBe(true);
  });

  it("切換模式可取消或確認，兩邊各自保留未儲存的內文", () => {
    const { result } = renderSession();
    const visual = "<p>視覺草稿</p>";
    const raw = '<div style="color:red">原始草稿</div>';
    act(() => result.current.authoring.onContentChange(visual));
    act(() => result.current.authoring.onModeChange("raw"));
    expect(result.current.authoring.content).toBe(visual);
    act(() => result.current.authoring.onContentChange(raw));
    act(() => result.current.authoring.onModeChange("visual"));
    expect(result.current.authoring.pendingSwitchTarget).toBe("visual");
    act(() => result.current.authoring.onCancelPendingSwitch());
    expect(result.current.authoring).toMatchObject({ authoringMode: "raw", content: raw, pendingSwitchTarget: null });
    act(() => result.current.authoring.onModeChange("visual"));
    act(() => result.current.authoring.onConfirmPendingSwitch());
    expect(result.current.authoring).toMatchObject({ authoringMode: "visual", content: visual });
    act(() => result.current.authoring.onModeChange("raw"));
    expect(result.current.authoring.content).toBe(raw);
  });

  it("還原案例時以已儲存的公開設定比對版本，不採用尚未送出的變更", async () => {
    const version = { id: "v1", title: "舊版" };
    fetchMock.mockResolvedValueOnce(ok({ ...version, snapshot: { brandName: "客戶", brandPublic: true } }))
      .mockResolvedValueOnce(ok({ skippedTags: ["舊標籤"], warnings: ["品牌名稱維持不公開"] }));
    const { result } = renderSession({ type: "CASE", brandName: "客戶", brandPublic: false });
    act(() => result.current.caseFields.onBrandPublicChange(true));
    await act(() => result.current.history.askRestore(version));
    expect(result.current.history.pendingRestoreVersion?.hidden).toEqual(["品牌名稱"]);
    await act(() => result.current.history.restoreVersion());
    expect(result.current.history.restoreNotes).toEqual({ skipped: ["舊標籤"], warnings: ["品牌名稱維持不公開"] });
  });
});
