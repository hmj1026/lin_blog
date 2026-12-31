import { buffer } from "node:stream/consumers";
import { Readable } from "node:stream";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMediaUseCases } from "@/modules/media/application/use-cases";
import type { ImageProcessorPort, StoragePort, UploadRecord, UploadRepository } from "@/modules/media/application/ports";
import { processImage, resizeImage } from "@/modules/media/infrastructure/image-processor";
import { InMemoryStorageAdapter } from "@/modules/media/infrastructure/storage";

const KEY = "uploads/a.png";
const upload = (patch: Partial<UploadRecord> = {}) => ({
  id: "a", storageKey: KEY, mimeType: "image/png", visibility: "PUBLIC", deletedAt: null, width: null, height: null, ...patch,
}) as UploadRecord;
const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#336699" } }).png().toBuffer();

function setup() {
  const adapter = new InMemoryStorageAdapter();
  const storage: StoragePort = {
    putObject: vi.fn(async (params) => { await adapter.putObject(params); return { ok: true as const }; }),
    getObjectStream: vi.fn(async ({ key }) => adapter.has(key)
      ? { ok: true as const, ...await adapter.getObjectStream({ key }) } : { ok: false as const, reason: "not-found" as const }),
  };
  const resize = vi.fn<ImageProcessorPort["resize"]>((load, width) => resizeImage(load, width, 85));
  const saveDimensions = vi.fn(async () => {});
  const useCases = createMediaUseCases({
    uploads: { saveDimensions } as unknown as UploadRepository,
    storage, imageProcessor: { process: vi.fn(), resize }, references: {} as never,
  });
  return { adapter, storage, resize, saveDimensions, useCases };
}

async function read(opened: Awaited<ReturnType<ReturnType<typeof setup>["useCases"]["openImage"]>>) {
  if (!opened.ok) throw new Error("讀不到圖片");
  return buffer(opened.stream as Readable);
}

describe("圖片的多種尺寸", () => {
  let context: ReturnType<typeof setup>;
  beforeEach(() => { context = setup(); });

  it("第一次請求時產生並保存，之後直接提供", async () => {
    const { adapter, resize, saveDimensions, useCases } = context;
    await adapter.putObject({ key: KEY, contentType: "image/png", body: await picture(1200, 600) });

    const first = await useCases.openImage(upload(), 480);
    expect(first).toMatchObject({ ok: true, contentType: "image/webp", degraded: false });
    expect(await sharp(await read(first)).metadata()).toMatchObject({ format: "webp", width: 480, height: 240 });
    expect(saveDimensions).toHaveBeenCalledWith("a", { width: 1200, height: 600 });
    expect(adapter.size).toBe(2);

    await read(await useCases.openImage(upload(), 480));
    expect(resize).toHaveBeenCalledTimes(1);
  });

  it("相同圖片與寬度的同時請求只轉一次", async () => {
    const { adapter, resize, useCases } = context;
    await adapter.putObject({ key: KEY, contentType: "image/png", body: await picture(1200, 600) });

    const bodies = await Promise.all(Array.from({ length: 5 }, async () => read(await useCases.openImage(upload(), 960))));

    expect(resize).toHaveBeenCalledTimes(1);
    expect(new Set(bodies.map((body) => body.toString("base64"))).size).toBe(1);
  });

  it.each([null, 600])("不放大：原圖較窄時提供原圖（已知寬度 %s）", async (width) => {
    const { adapter, resize, useCases } = context;
    const original = await picture(600, 300);
    await adapter.putObject({ key: KEY, contentType: "image/png", body: original });

    const opened = await useCases.openImage(upload({ width, height: width && 300 }), 960);

    expect(opened).toMatchObject({ ok: true, contentType: "image/png", degraded: false });
    expect(await read(opened)).toEqual(original);
    expect(adapter.size).toBe(1);
    expect(resize).toHaveBeenCalledTimes(width ? 0 : 1);
  });

  it.each(["image/gif", "image/svg+xml", "application/pdf"])("%s 不轉檔，直接提供原檔", async (mimeType) => {
    const { adapter, resize, useCases } = context;
    await adapter.putObject({ key: KEY, contentType: mimeType, body: Buffer.from("x") });

    expect((await read(await useCases.openImage(upload({ mimeType }), 480))).toString()).toBe("x");
    expect(resize).not.toHaveBeenCalled();
  });

  it("轉檔失敗時提供原圖並記錄，5 分鐘內不重試，之後可再試", async () => {
    const { adapter, resize, useCases } = context;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await adapter.putObject({ key: KEY, contentType: "image/png", body: Buffer.from("不是圖片") });

    const now = vi.spyOn(Date, "now");
    const start = Date.now();
    for (const [elapsed, times] of [[0, 1], [299_000, 1], [301_000, 2]]) {
      now.mockReturnValue(start + elapsed);
      const opened = await useCases.openImage(upload(), 480);
      expect(opened).toMatchObject({ ok: true, degraded: true });
      expect((await read(opened)).toString()).toBe("不是圖片");
      expect(resize).toHaveBeenCalledTimes(times);
    }
    now.mockRestore();
    expect(log.mock.calls[0][0]).toContain("media.resize_failed");
    expect(adapter.size).toBe(1);
    log.mockRestore();
  });

  it("尺寸存不進儲存空間時提供原圖並記錄", async () => {
    const { adapter, storage, useCases } = context;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await adapter.putObject({ key: KEY, contentType: "image/png", body: await picture(1200, 600) });
    vi.mocked(storage.putObject).mockResolvedValue({ ok: false, retryable: true, message: "滿了" });

    expect(await useCases.openImage(upload(), 480)).toMatchObject({ ok: true, contentType: "image/png", degraded: true });
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("原檔遺失時回報找不到", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await context.useCases.openImage(upload(), 480)).toEqual({ ok: false, reason: "not-found" });
    log.mockRestore();
  });

  it("已知尺寸過大時直接提供原圖，不讀檔也不排隊", async () => {
    const { adapter, resize, useCases } = context;
    await adapter.putObject({ key: KEY, contentType: "image/png", body: Buffer.from("x") });
    for (const [size, width] of [[{ width: 1920, height: 12_000 }, 1600], [{ width: 8000, height: 6000 }, 480]] as const) {
      expect(await useCases.openImage(upload(size), width)).toMatchObject({ ok: true, contentType: "image/png", degraded: false });
    }
    expect(resize).not.toHaveBeenCalled();
  });

  it("讀檔後才知道不適合縮小的圖片（例如動畫）會記住，不重複讀取", async () => {
    const { adapter, resize, useCases } = context;
    await adapter.putObject({ key: KEY, contentType: "image/webp", body: Buffer.from("x") });
    resize.mockResolvedValue({ width: 1200, height: 600, resized: null });
    const animated = upload({ width: 1200, height: 600, mimeType: "image/webp" });

    for (let i = 0; i < 3; i++) expect(await useCases.openImage(animated, 480)).toMatchObject({ ok: true, degraded: false });
    expect(resize).toHaveBeenCalledTimes(1);
  });

  it("記住的結果有數量上限，最舊的先移除", async () => {
    const { adapter, resize, useCases } = context;
    await adapter.putObject({ key: KEY, contentType: "image/png", body: Buffer.from("x") });
    resize.mockResolvedValue({ width: 1200, height: 600, resized: null });
    vi.mocked(context.storage.getObjectStream).mockImplementation(async ({ key }) => key.endsWith(".webp")
      ? { ok: false, reason: "not-found" } : { ok: true, stream: Readable.from(["x"]) });
    const open = (index: number) => useCases.openImage(upload({ storageKey: `uploads/${index}` }), 480);

    for (let index = 0; index <= 1000; index++) await open(index);
    await open(1000);
    expect(resize).toHaveBeenCalledTimes(1001);
    await open(0);
    expect(resize).toHaveBeenCalledTimes(1002);
  });

  it("讀取縮圖時儲存空間出錯，記錄後提供原圖，不重新轉檔", async () => {
    const { adapter, storage, resize, useCases } = context;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await adapter.putObject({ key: KEY, contentType: "image/png", body: await picture(1200, 600) });
    const original = vi.mocked(storage.getObjectStream).getMockImplementation()!;
    vi.mocked(storage.getObjectStream).mockImplementation(async (params) => {
      if (params.key.endsWith(".webp")) throw new Error("沒有權限");
      return original(params);
    });

    expect(await useCases.openImage(upload(), 480)).toMatchObject({ ok: true, contentType: "image/png", degraded: true });
    expect(log.mock.calls[0][0]).toContain("media.variant_read_failed");
    expect(resize).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("讀取原圖停住時會關閉串流並改以原圖回應", async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { storage, useCases } = context;
    const stalled = new Readable({ read() {} });
    vi.mocked(storage.getObjectStream)
      .mockResolvedValueOnce({ ok: false, reason: "not-found" })
      .mockResolvedValueOnce({ ok: true, stream: stalled })
      .mockResolvedValue({ ok: true, stream: Readable.from(["x"]) });

    const opened = useCases.openImage(upload(), 480);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(await opened).toMatchObject({ ok: true, degraded: true });
    expect(stalled.destroyed).toBe(true);
    log.mockRestore();
    vi.useRealTimers();
  });

  it("上傳時記錄壓縮後的寬高", async () => {
    const create = vi.fn(async () => ({ id: "n" }));
    const useCases = createMediaUseCases({
      uploads: { create } as unknown as UploadRepository, storage: context.storage, references: {} as never,
      imageProcessor: {
        process: (input, mimeType) => processImage(input, mimeType, { enabled: true, maxWidth: 1920, quality: 85 }), resize: vi.fn(),
      },
    });
    await useCases.uploadFile({ buffer: await picture(2400, 1200), mimeType: "image/png", originalName: "a.png" });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ width: 1920, height: 960 }));
  });
});

describe("轉檔的並行上限", () => {
  it("上傳壓縮與縮圖共用同一個名額，輪到時才讀取原圖", async () => {
    const source = await picture(1200, 600);
    let active = 0;
    let peak = 0;
    const load = async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return source;
    };
    const jobs = [1, 2, 3].map(() => resizeImage(load, 480, 85));
    const failed = resizeImage(async () => { throw new Error("讀取失敗"); }, 480, 85);
    const compressed = processImage(source, "image/png", { enabled: true, maxWidth: 100, quality: 85 });

    await expect(failed).rejects.toThrow("讀取失敗");
    await Promise.all(jobs);
    expect(peak).toBe(1);
    expect((await compressed).mimeType).toBe("image/webp");
  });

  it("讀取原圖停住時逾時放棄，後面的圖片照常處理", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const stuck = expect(resizeImage((given) => { signal = given; return new Promise(() => {}); }, 480, 85)).rejects.toThrow("逾時");
    await vi.advanceTimersByTimeAsync(30_000);
    await stuck;
    vi.useRealTimers();
    expect(signal!.aborted).toBe(true);

    const source = await picture(600, 300);
    expect((await resizeImage(async () => source, 480, 85)).resized).not.toBeNull();
  });

  it("以轉正後的寬高判斷是否需要縮小", async () => {
    const source = await sharp({ create: { width: 600, height: 300, channels: 3, background: "red" } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer();
    expect(await resizeImage(async () => source, 480, 85)).toEqual({ width: 300, height: 600, resized: null });
  });

  it("極長或像素過多的圖片維持原圖，避免轉檔耗盡記憶體", async () => {
    const tall = await picture(1920, 12_000);
    expect(await resizeImage(async () => tall, 1600, 85)).toEqual({ width: 1920, height: 12_000, resized: null });
    expect((await resizeImage(async () => tall, 480, 85)).resized).not.toBeNull();
    const huge = await picture(8000, 6000);
    expect((await resizeImage(async () => huge, 480, 85)).resized).toBeNull();
  });

  it("動畫圖片維持原圖，避免只剩第一格", async () => {
    const frame = (background: string) => sharp({ create: { width: 600, height: 600, channels: 3, background } }).png().toBuffer();
    const animated = await sharp([await frame("red"), await frame("blue")], { join: { animated: true } }).webp().toBuffer();
    expect((await sharp(animated).metadata()).pages).toBe(2);
    expect((await resizeImage(async () => animated, 480, 85)).resized).toBeNull();
  });
});
