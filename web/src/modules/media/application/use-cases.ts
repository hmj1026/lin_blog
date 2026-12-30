import { randomUUID } from "crypto";
import path from "path";
import { isRecroppable } from "@/lib/media/file-type";
import { loadPage } from "@/lib/pagination-utils";
import type { UploadRepository, StoragePort, ImageProcessorPort, MediaReferenceRepository, StoredFile, UploadMetadata } from "./ports";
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
