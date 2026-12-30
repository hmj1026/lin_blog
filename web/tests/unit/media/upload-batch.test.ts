import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeUploadFailures, uploadBatch } from "@/lib/media/upload-batch";

const fetchMock = vi.fn();
const file = (name: string) => new File(["x"], name, { type: "image/png" });
const reply = (status = 200, message?: string) =>
  new Response(JSON.stringify({ success: status < 400, message }), { status });
const sentNames = () => fetchMock.mock.calls.map(([, init]) => (init.body.get("file") as File).name);

describe("uploadBatch", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("依序逐一上傳並回報進度", async () => {
    let active = 0;
    let peak = 0;
    fetchMock.mockImplementation(async () => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return reply();
    });
    const progress: number[] = [];

    const failures = await uploadBatch([file("a.png"), file("b.png"), file("c.png")], (current) => progress.push(current));

    expect(failures).toEqual([]);
    expect(sentNames()).toEqual(["a.png", "b.png", "c.png"]);
    expect(peak).toBe(1);
    expect(progress).toEqual([1, 2, 3]);
  });

  it("單一檔案失敗時繼續上傳其餘檔案", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(413, "檔案過大，上限為 10MB"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(reply());

    const failures = await uploadBatch([file("a.png"), file("b.png"), file("c.png")], () => {});

    expect(sentNames()).toHaveLength(3);
    expect(failures.map((item) => [item.file.name, item.message])).toEqual([
      ["a.png", "檔案過大，上限為 10MB"],
      ["b.png", "上傳失敗：無法連線，請檢查網路後再試"],
    ]);
  });

  it("遇到限流時停止送出，未上傳的檔案全部列為失敗", async () => {
    fetchMock.mockResolvedValueOnce(reply()).mockResolvedValueOnce(reply(429, "Too many requests"));

    const failures = await uploadBatch([file("a.png"), file("b.png"), file("c.png")], () => {});

    expect(sentNames()).toEqual(["a.png", "b.png"]);
    expect(failures.map((item) => item.file.name)).toEqual(["b.png", "c.png"]);
    expect(failures[0].message).toBe("上傳過於頻繁，請約 5 分鐘後再試");
  });
});

describe("describeUploadFailures", () => {
  it("相同原因的檔案合併成一行", () => {
    expect(describeUploadFailures([
      { file: file("a.png"), message: "檔案過大" },
      { file: file("b.txt"), message: "類型不符" },
      { file: file("c.png"), message: "檔案過大" },
    ])).toBe("檔案過大：「a.png」、「c.png」\n類型不符：「b.txt」");
  });
});
