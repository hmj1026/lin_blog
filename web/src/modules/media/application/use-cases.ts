import { randomUUID } from "crypto";
import path from "path";
import { buffer as readAll } from "stream/consumers";
import { isResizable, isRecroppable } from "@/lib/media/file-type";
import { canResize, type ImageWidth } from "@/lib/media/image-widths";
import { logger } from "@/lib/logger";
import { abortableStream } from "@/lib/server/abortable-stream";
import { loadPage } from "@/lib/pagination-utils";
import type { UploadRepository, StoragePort, ImageProcessorPort, MediaReferenceRepository, StorageStreamResult, StoredFile, UploadMetadata, UploadRecord } from "./ports";
import type { UploadVisibility } from "../domain";

const MAX_LIST_TAKE = 200;

function boundedInteger(value: number | undefined, fallback: number, min: number, max: number) {
  const normalized = Number.isFinite(value) ? Math.trunc(value as number) : fallback;
  return Math.max(min, Math.min(normalized, max));
}

const EXTENSIONS: Record<string, string> = {
  "image/webp": ".webp",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/avif": ".avif",
};

/** 副檔名依實際類型決定，其他類型沿用原檔名。 */
function createStorageKey(mimeType: string, originalName: string) {
  const ext = EXTENSIONS[mimeType] || path.extname(originalName || "").toLowerCase() || ".bin";
  return `uploads/${randomUUID()}${ext.length <= 10 ? ext : ".bin"}`;
}

/** 各種寬度與原圖存放在同一處，以原檔名加上寬度命名。 */
const variantKey = (storageKey: string, width: ImageWidth) => `${storageKey}.w${width}.webp`;

/** 縮圖已備妥、不需要縮小，或失敗而暫時改用原圖。 */
type VariantOutcome = "ready" | "original" | "failed";

/** 失敗後隔一段時間才重試，避免壞掉的圖片每次請求都重新讀取與轉檔。 */
const RETRY_FAILED_MS = 5 * 60 * 1000;
const MAX_REMEMBERED = 1000;

/** `degraded` 表示暫時以原圖代替，不應長期快取。 */
export type OpenedImage = (Extract<StorageStreamResult, { ok: true }> & { degraded: boolean }) | { ok: false; reason: "not-found" };

/**
 * 裁切結果的原圖：第一次裁切時附上原始檔，重新裁切時指定既有圖片。
 */
export type CropSource =
  | { buffer: Buffer; mimeType: string }
  | { uploadId: string };

export type MediaUseCases = ReturnType<typeof createMediaUseCases>;

/**
 * 建立媒體模組的 Use Cases
 * 包含檔案上傳、串流讀取、列表查詢、軟刪除等邏輯
 *
 * @param deps - 依賴的 Repository 與 Ports
 */
export function createMediaUseCases(deps: {
  uploads: UploadRepository;
  storage: StoragePort;
  imageProcessor: ImageProcessorPort;
  references: MediaReferenceRepository;
}) {
  /** 進行中的縮圖；相同圖片與寬度的同時請求共用一次工作。 */
  const resizing = new Map<string, Promise<VariantOutcome>>();
  /** 讀檔後才知道要提供原圖的結果（例如動畫）與近期的失敗，下次不再讀檔；超過上限時移除最舊的。 */
  const remembered = new Map<string, { outcome: "original" | "failed"; until: number }>();

  function remember(key: string, outcome: VariantOutcome) {
    remembered.delete(key);
    if (outcome === "ready") return;
    remembered.set(key, { outcome, until: outcome === "failed" ? Date.now() + RETRY_FAILED_MS : Infinity });
    if (remembered.size > MAX_REMEMBERED) remembered.delete(remembered.keys().next().value!);
  }

  async function createVariant(upload: UploadRecord, width: ImageWidth, key: string): Promise<VariantOutcome> {
    try {
      const { resized, ...dimensions } = await deps.imageProcessor.resize(async (signal) => {
        const source = await deps.storage.getObjectStream({ key: upload.storageKey });
        if (!source.ok) throw new Error("原檔不存在");
        return readAll(abortableStream(source.stream, signal));
      }, width);
      if (upload.width === null) await deps.uploads.saveDimensions(upload.id, dimensions);
      if (!resized) return "original";
      const put = await deps.storage.putObject({ key, contentType: "image/webp", body: resized });
      if (!put.ok) throw new Error(put.message);
      return "ready";
    } catch (error) {
      logger.error("media.resize_failed", { uploadId: upload.id, width, error: String(error) });
      return "failed";
    }
  }

  function ensureVariant(upload: UploadRecord, width: ImageWidth, key: string) {
    const running = resizing.get(key);
    if (running) return running;
    const job = createVariant(upload, width, key).then((outcome) => {
      remember(key, outcome);
      resizing.delete(key);
      return outcome;
    });
    resizing.set(key, job);
    return job;
  }

  /** 開啟已產生的縮圖；尚未產生為 "missing"，儲存空間出錯為 "failed"。 */
  async function openVariant(key: string) {
    try {
      const stored = await deps.storage.getObjectStream({ key });
      return stored.ok ? stored : "missing";
    } catch (error) {
      logger.error("media.variant_read_failed", { key, error: String(error) });
      return "failed";
    }
  }

  return {
    /**
     * 查詢上傳檔案列表（支援檔名搜尋、類型篩選）
     */
    listUploads: async (params: { search?: string; type?: string; take?: number }) => {
      const take = Math.max(1, Math.min(params.take ?? 100, MAX_LIST_TAKE));
      return deps.uploads.list({ search: params.search, type: params.type, take });
    },

    /** 以有界參數取得管理端媒體分頁，避免無限制查詢。 */
    listUploadsPage: async (params: { search?: string; type?: string; deleted?: boolean; missingAlt?: boolean; page?: number; pageSize?: number }) => {
      const search = params.search?.trim().slice(0, 100) || undefined;
      // type 以 mime 前綴透傳（對齊 listUploads），由 repository 以 startsWith 過濾；
      // 不再以固定白名單靜默降級為「回傳全部類型」。
      const type = params.type?.trim() || undefined;
      const pageSize = boundedInteger(params.pageSize, 20, 1, 100);
      return loadPage({ page: params.page, pageSize }, (page) =>
        deps.uploads.listPage({ search, type, deleted: params.deleted, missingAlt: params.missingAlt, page, pageSize })
      );
    },

    /** 更新替代文字與說明；空字串存為 null，方便找出尚未填寫的圖片。 */
    updateUploadMetadata: async (id: string, data: UploadMetadata) => {
      const entries = Object.entries(data)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, value || null]);
      return { ok: await deps.uploads.updateMetadata(id, Object.fromEntries(entries)) };
    },

    /**
     * 建立新的上傳記錄
     */
    createUpload: (data: {
      originalName: string;
      storageKey: string;
      mimeType: string;
      size: number;
      visibility: UploadVisibility;
    }) => deps.uploads.create(data),

    /**
     * 根據 ID 取得上傳記錄
     */
    getUploadById: (id: string) => deps.uploads.getById(id),

    /**
     * 上傳檔案：圖片壓縮 → 副檔名/key 推導 → 寫入儲存 → 建立記錄。
     * 儲存失敗以離散結果回傳，讓上層決定 503（可重試）/ 500（不可重試）。
     */
    uploadFile: async (input: {
      buffer: Buffer;
      mimeType: string;
      originalName: string;
      source?: CropSource;
    }): Promise<
      | { ok: true; id: string; src: string }
      | { ok: false; error: "source-not-found" }
      | { ok: false; error: "storage"; retryable: boolean; message: string }
    > => {
      const recropped = input.source && "uploadId" in input.source
        ? await deps.uploads.getById(input.source.uploadId) : null;
      if (input.source && "uploadId" in input.source
        && (!recropped || recropped.deletedAt || !isRecroppable(recropped.mimeType))) {
        return { ok: false, error: "source-not-found" };
      }

      const processed = await deps.imageProcessor.process(input.buffer, input.mimeType);
      const buffer = Buffer.from(processed.buffer);
      const mimeType = processed.mimeType;

      const storageKey = createStorageKey(mimeType, input.originalName);

      const put = await deps.storage.putObject({ key: storageKey, contentType: mimeType, body: buffer });
      if (!put.ok) {
        return { ok: false, error: "storage", retryable: put.retryable, message: put.message };
      }

      let source: StoredFile | undefined = recropped
        ? recropped.source ?? { storageKey: recropped.storageKey, mimeType: recropped.mimeType } : undefined;
      if (input.source && "buffer" in input.source) {
        // 原圖不壓縮也不轉檔，重新裁切時才有完整畫質
        source = { storageKey: createStorageKey(input.source.mimeType, input.originalName), mimeType: input.source.mimeType };
        const kept = await deps.storage.putObject({ key: source.storageKey, contentType: source.mimeType, body: input.source.buffer });
        if (!kept.ok) return { ok: false, error: "storage", retryable: kept.retryable, message: kept.message };
      }

      const created = await deps.uploads.create({
        originalName: recropped?.originalName || input.originalName || path.basename(storageKey),
        storageKey,
        mimeType,
        size: buffer.length,
        width: processed.width,
        height: processed.height,
        visibility: "PUBLIC",
        ...(source ? { source } : {}),
        ...(recropped ? { altText: recropped.altText, caption: recropped.caption } : {}),
      });

      return { ok: true, id: created.id, src: `/api/files/${created.id}` };
    },

    /**
     * 取得檔案串流（僅封裝儲存讀取）。存在/軟刪除/可見性檢查由呼叫端搭配讀取門面處理。
     * 儲存回報 NOT_FOUND 時回傳 { ok: false, reason: "not-found" }。
     */
    openFileStream: (storageKey: string) => deps.storage.getObjectStream({ key: storageKey }),

    /**
     * 開啟指定寬度的圖片：第一次請求時縮小並保存，原圖較窄或不適合縮小時提供原圖。
     * 存在、軟刪除與可見性由呼叫端先檢查，與原圖相同。
     */
    openImage: async (upload: UploadRecord, width: ImageWidth): Promise<OpenedImage> => {
      const openOriginal = async (degraded: boolean): Promise<OpenedImage> => {
        const stored = await deps.storage.getObjectStream({ key: upload.storageKey });
        return stored.ok ? { ...stored, contentType: stored.contentType ?? upload.mimeType, degraded } : stored;
      };
      if (!isResizable(upload.mimeType)) return openOriginal(false);
      const { width: originalWidth, height } = upload;
      if (originalWidth !== null && height !== null && !canResize({ width: originalWidth, height }, width)) return openOriginal(false);

      const key = variantKey(upload.storageKey, width);
      const known = remembered.get(key);
      if (known && known.until > Date.now()) return openOriginal(known.outcome === "failed");

      let variant = await openVariant(key);
      if (variant === "missing") {
        const outcome = await ensureVariant(upload, width, key);
        if (outcome !== "ready") return openOriginal(outcome === "failed");
        variant = await openVariant(key);
      }
      return typeof variant === "string" ? openOriginal(true) : { ...variant, contentType: "image/webp", degraded: false };
    },

    /** 開啟重新裁切用的原圖；未裁切過的圖片即為原圖。 */
    openCropSource: async (id: string) => {
      const upload = await deps.uploads.getById(id);
      if (!upload || upload.deletedAt || !isRecroppable(upload.mimeType)) return { ok: false as const };
      const file = upload.source ?? { storageKey: upload.storageKey, mimeType: upload.mimeType };
      const stored = await deps.storage.getObjectStream({ key: file.storageKey });
      return stored.ok ? { ...stored, mimeType: file.mimeType } : { ok: false as const };
    },

    /** 取得刪除確認所需的檔案與結構化引用摘要。 */
    getUploadDeletionImpact: async (id: string) => {
      const upload = await deps.uploads.getById(id);
      if (!upload || upload.deletedAt) return { ok: false as const, error: "not-found" as const };
      const references = await deps.references.listStructuredReferences(id);
      return { ok: true as const, upload, references };
    },

    /** 復原已刪除的檔案；先確認儲存空間仍有原檔，避免復原後網址仍無法開啟。 */
    restoreUpload: async (id: string) => {
      const existing = await deps.uploads.getById(id);
      if (!existing?.deletedAt) return { ok: false as const, error: "not-found" as const };
      const stored = await deps.storage.getObjectStream({ key: existing.storageKey });
      if (!stored.ok) return { ok: false as const, error: "file-missing" as const };
      // 只需確認存在，立即釋放未讀取的串流
      if ("destroy" in stored.stream) stored.stream.destroy();
      else await stored.stream.cancel();
      await deps.uploads.restore(id);
      return { ok: true as const };
    },

    /**
     * 軟刪除上傳記錄。若檔案不存在或已刪除，回傳 error: "not-found"
     */
    softDeleteUpload: async (id: string) => {
      const existing = await deps.uploads.getById(id);
      if (!existing || existing.deletedAt) return { ok: false as const, error: "not-found" as const };
      // 引用重驗與軟刪除於同一交易內原子執行，避免「檢查與刪除」之間的競態讓仍被引用的媒體被刪除。
      const result = await deps.references.softDeleteUploadIfUnreferenced(id);
      if (!result.ok) {
        if (result.reason === "conflict") return { ok: false as const, error: "conflict" as const };
        return { ok: false as const, error: "referenced" as const, references: result.references };
      }
      return { ok: true as const };
    },
  };
}
