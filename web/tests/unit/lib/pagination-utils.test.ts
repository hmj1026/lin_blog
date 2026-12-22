import { describe, it, expect, vi } from "vitest";
import { computeTotalPages, loadPage } from "@/lib/pagination-utils";

describe("computeTotalPages", () => {
  it("ceils total/pageSize", () => {
    expect(computeTotalPages(25, 10)).toBe(3);
  });

  it("never returns less than 1, even for zero total", () => {
    expect(computeTotalPages(0, 10)).toBe(1);
  });
});

describe("loadPage", () => {
  /** 模擬共 25 筆、每頁 10 筆的資料來源。 */
  const source = (total: number) =>
    vi.fn(async (page: number) => ({ total, items: Array.from({ length: total }, (_, i) => i).slice((page - 1) * 10, page * 10) }));

  it("頁碼超過總頁數時，改讀實際的最後一頁", async () => {
    const load = source(25);
    const result = await loadPage({ page: 5, pageSize: 10 }, load);
    expect(result).toEqual({ total: 25, items: [20, 21, 22, 23, 24], page: 3, pageSize: 10, totalPages: 3 });
  });

  it("頁碼在範圍內時只查詢一次", async () => {
    const load = source(25);
    await loadPage({ page: 2, pageSize: 10 }, load);
    expect(load.mock.calls).toEqual([[2]]);
  });

  it("沒有任何資料時不重複查詢", async () => {
    const load = source(0);
    const result = await loadPage({ page: 5, pageSize: 10 }, load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ total: 0, items: [], page: 5, pageSize: 10, totalPages: 1 });
  });

  it.each([[0, 1], [-3, 1], [Number.NaN, 1], [2.7, 2], [undefined, 1], [999_999, 10_000]])(
    "網址帶入的頁碼 %s 以 %s 查詢",
    async (requested, expected) => {
      const load = source(0);
      await loadPage({ page: requested, pageSize: 10 }, load);
      expect(load).toHaveBeenCalledWith(expected);
    }
  );
});
