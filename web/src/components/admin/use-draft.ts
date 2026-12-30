"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import type { DraftPage } from "@/modules/page-drafts/client";
import { useUnsavedChanges } from "./use-unsaved-changes";

/** 停止編輯多久後自動儲存。 */
const AUTOSAVE_DELAY_MS = 1000;
/** 超過 API 限流後多久再試。 */
const THROTTLE_RETRY_MS = 30_000;

export type DraftMeta = { revision: number; editorName: string | null; updatedAt: string | Date };
export type DraftState<Content> = (DraftMeta & { content: Content }) | null;

/** publicRevision 只有發布回 428 時有意義。 */
type Result<T> = { data: T } | { status: number; message: string; publicRevision?: number };

async function request<T>(url: string, fallback: string, method: string, body?: string): Promise<Result<T>> {
  try {
    const response = await fetch(url, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body });
    const json = await parseApiResponse<T>(response);
    return isApiSuccess(response, json)
      ? { data: json.data }
      // 限流訊息來自 proxy，是英文
      : {
        status: response.status,
        message: response.status === 429 ? "操作次數過多，請稍後再試" : getApiErrorMessage(json, fallback),
        publicRevision: Number(response.headers.get("x-public-revision")),
      };
  } catch (error) {
    console.warn(fallback, error);
    return { status: 0, message: fallback };
  }
}

/**
 * 草稿的自動儲存、衝突處理與發布。同一時間只送出一個請求。
 *
 * content 為目前畫面要儲存的內容；第一次 render 的值視為已儲存。
 */
export function useDraft({ page, content, draft, publicRevision, onPublicChanged }: {
  page: DraftPage;
  content: object;
  draft: DraftMeta | null;
  publicRevision: number;
  /** 自己發布成功，或發布時得知公開內容已被其他人更新。 */
  onPublicChanged?: () => void;
}) {
  const url = `/api/page-drafts/${page}`;
  const json = JSON.stringify(content);
  const hydrated = useHydrated();
  const [saved, setSaved] = useState(() => ({
    json, revision: draft?.revision ?? 0, editorName: draft?.editorName ?? null, updatedAt: draft?.updatedAt ?? null,
  }));
  const [base, setBase] = useState(publicRevision);
  const [busy, setBusy] = useState<"save" | "publish" | "discard" | null>(null);
  const [failure, setFailure] = useState<{ json: string; message: string; throttled?: boolean } | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [overwrite, setOverwrite] = useState<{ message: string; publicRevision: number } | null>(null);
  const [published, setPublished] = useState(false);
  const [version, setVersion] = useState(0);
  const inFlight = useRef(false);

  const dirty = json !== saved.json;
  // 儲存中即使內容改回原樣，送出中的版本仍會覆蓋草稿
  const unsaved = useUnsavedChanges(dirty || busy === "save");

  /** 期間已有請求時直接略過；該請求結束後自動儲存會再排程。 */
  async function exclusively(kind: NonNullable<typeof busy>, work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    try {
      await work();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function write(revision: number) {
    setFailure(null);
    const body = `{"content":${json},"revision":${revision},"publicRevision":${base}}`;
    const result = await request<DraftMeta>(url, "草稿儲存失敗", "PUT", body);
    if ("data" in result) {
      setSaved({ json, ...result.data });
      setConflict(null);
      setActionError(null);
      setPublished(false);
      setVersion((value) => value + 1);
    } else if (result.status === 412) setConflict(result.message);
    else if (result.status === 429) setFailure({ json, message: "儲存次數過多，稍後會自動重試。", throttled: true });
    else setFailure({ json, message: result.message });
  }

  const save = () => exclusively("save", () => write(saved.revision));
  const autosave = useEffectEvent(save);

  // 被限流時固定延後重試，期間的編輯不重新計時也不提早送出
  const throttled = dirty && !conflict && failure?.throttled === true;
  useEffect(() => {
    if (!throttled) return;
    const timer = setTimeout(() => void autosave(), THROTTLE_RETRY_MS);
    return () => clearTimeout(timer);
  }, [throttled, failure]);

  // 同一份內容儲存失敗後不自動重送，等使用者重試或繼續編輯
  const waiting = dirty && !busy && !conflict && !throttled && failure?.json !== json;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => void autosave(), AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting, json]);

  return {
    hydrated,
    dirty,
    busy,
    conflict,
    actionError,
    overwrite,
    published,
    version,
    revision: saved.revision,
    hasDraft: saved.revision > 0,
    editorName: saved.editorName,
    updatedAt: saved.updatedAt,
    failure: dirty ? failure?.message ?? null : null,
    unsaved,
    save,
    dismissOverwrite: () => setOverwrite(null),

    /** 取得對方的修訂號後，以畫面上的內容覆寫。 */
    replaceWithMine: () => exclusively("save", async () => {
      const latest = await request<DraftMeta | null>(url, "草稿讀取失敗", "GET");
      if ("data" in latest) await write(latest.data?.revision ?? 0);
      else setFailure({ json, message: latest.message });
    }),

    /** confirm 是使用者同意取代的公開版本號。 */
    publish: (confirm?: number) => exclusively("publish", async () => {
      setActionError(null);
      const result = await request<{ publicRevision: number }>(
        `${url}/publish`, "發布失敗", "POST", JSON.stringify({ revision: saved.revision, confirm }),
      );
      setOverwrite(null);
      if ("data" in result) {
        setBase(result.data.publicRevision);
        setSaved((value) => ({ json: value.json, revision: 0, editorName: null, updatedAt: null }));
        setPublished(true);
        setVersion((value) => value + 1);
        onPublicChanged?.();
      } else if (result.status === 428) {
        setOverwrite({ message: result.message, publicRevision: result.publicRevision! });
        onPublicChanged?.();
      }
      else if (result.status === 412) setConflict(result.message);
      else setActionError(result.message);
    }),

    discard: () => exclusively("discard", async () => {
      setActionError(null);
      const result = await request(url, "捨棄草稿失敗", "DELETE", JSON.stringify({ revision: saved.revision }));
      // 重新載入即回到目前公開的內容
      if ("data" in result) unsaved.reloadDiscardingChanges();
      else if (result.status === 412) setConflict(result.message);
      else setActionError(result.message);
    }),
  };
}

export type Draft = ReturnType<typeof useDraft>;
