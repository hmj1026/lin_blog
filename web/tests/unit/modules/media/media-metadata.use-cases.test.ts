import { describe, expect, it, vi } from "vitest";
import { createMediaUseCases } from "@/modules/media/application/use-cases";

/** 只提供本檔用到的記憶體版 repository。 */
function setup() {
  const rows = new Map([["u1", { altText: "舊" as string | null, caption: "說明" as string | null }]]);
  const listPage = vi.fn().mockResolvedValue({ items: [], total: 0 });
  const useCases = createMediaUseCases({
    uploads: {
      listPage,
      updateMetadata: async (id: string, data: object) => {
        const row = rows.get(id);
        if (row) rows.set(id, { ...row, ...data });
        return Boolean(row);
      },
    } as never,
    storage: {} as never, imageProcessor: {} as never, references: {} as never,
  });
  return { rows, listPage, useCases };
}

describe("媒體資訊", () => {
  it.each([
    [{ altText: "新" }, { altText: "新", caption: "說明" }],
    [{ altText: "", caption: null }, { altText: null, caption: null }],
    [{ altText: undefined, caption: "改" }, { altText: "舊", caption: "改" }],
  ])("更新 %j 後為 %j", async (data, expected) => {
    const { rows, useCases } = setup();

    expect(await useCases.updateUploadMetadata("u1", data)).toEqual({ ok: true });
    expect(rows.get("u1")).toStrictEqual(expected);
  });

  it("不存在的媒體回報失敗", async () => {
    expect(await setup().useCases.updateUploadMetadata("gone", { altText: "x" })).toEqual({ ok: false });
  });

  it("缺替代文字的篩選傳到 repository", async () => {
    const { listPage, useCases } = setup();

    await useCases.listUploadsPage({ missingAlt: true });

    expect(listPage).toHaveBeenCalledWith(expect.objectContaining({ missingAlt: true }));
  });
});
