"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { POST_NOT_PUBLIC_CODE, PUBLISH_STATE_CHANGED_CODE } from "@/lib/errors";
import { leaveReloadNotice } from "./reload-notice";
import { useUnsavedChanges } from "./use-unsaved-changes";

/** 停止編輯多久後自動儲存。 */
const AUTOSAVE_DELAY_MS = 1000;
/** 超過 API 限流後多久再試。 */
const THROTTLE_RETRY_MS = 30_000;

export type DraftMeta = { revision: number; editorName: string | null; updatedAt: string | Date };
export type DraftState<Content> = (DraftMeta & { content: Content }) | null;

/** publicRevision 只有發布回 428 時有意義。 */
type Problem = { field: string; message: string };
/** 欄位與問題清單只有部分端點會回傳。 */
type Failure = { code?: string; field?: string; problems?: Problem[] };
type Result<T> = { data: T } | Failure & { status: number; message: string; publicRevision?: number };

async function request<T>(url: string, fallback: string, method: string, body?: string): Promise<Result<T>> {
  try {
    const response = await fetch(url, { method, cache: "no-store", headers: { "Content-Type": "application/json" }, body });
    const json = await parseApiResponse<T>(response);
    const details = json as { field?: string; problems?: Problem[] };
    return isApiSuccess(response, json)
      ? { data: json.data }
      // 限流訊息來自 proxy，是英文
      : {
        status: response.status,
        message: response.status === 429 ? "操作次數過多，請稍後再試" : getApiErrorMessage(json, fallback),
        code: json.success ? undefined : json.code,
        field: details.field,
        problems: details.problems,
        publicRevision: Number(response.headers.get("x-public-revision")),
      };
  } catch (error) {
    console.warn(fallback, error);
    return { status: 0, message: fallback };
  }
}

/** 文章留空發布時間時由伺服器填入；已儲存的內容跟著更新，畫面顯示填入的時間才不算修改。 */
function fillPublishedAt(json: string, publishedAt?: string | null): string {
  const content = JSON.parse(json);
  return publishedAt && content.publishedAt === null ? JSON.stringify({ ...content, publishedAt }) : json;
}

/**
 * 草稿的自動儲存、衝突處理與發布。同一時間只送出一個請求。
 *
 * content 為目前畫面要儲存的內容；第一次 render 的值視為已儲存。
 */
export function useDraft({ url, noun = "草稿", content, draft, publicRevision, expectedPublished, paused = null, onPublicChanged }: {
  /** 草稿端點；發布為其下的 `/publish`。 */
  url: string;
  /** 錯誤訊息中的稱呼，與 `DraftToolbar` 相同。 */
  noun?: string;
  content: object;
  draft: DraftMeta | null;
  publicRevision: number;
  /** 有給時發布會帶上畫面以為的公開狀態，伺服器發現不同就拒絕。 */
  expectedPublished?: boolean;
  /** 內容會移除格式而暫停自動儲存時的說明；手動儲存不受影響。 */
  paused?: string | null;
  /** 自己發布成功（`published`），或發布時得知公開內容已被其他人更新。文章發布成功時帶上公開的發布時間。 */
  onPublicChanged?: (published: boolean, publishedAt?: string | null) => void;
}) {
  const json = JSON.stringify(content);
  const hydrated = useHydrated();
  const [saved, setSaved] = useState(() => ({
    json, revision: draft?.revision ?? 0, editorName: draft?.editorName ?? null, updatedAt: draft?.updatedAt ?? null,
  }));
  const [base, setBase] = useState(publicRevision);
  const [busy, setBusy] = useState<"save" | "publish" | "discard" | null>(null);
  const [failure, setFailure] = useState<{ json: string; message: string; throttled?: boolean; field?: string } | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  /** 文章已不公開，無法再儲存或發布變更的說明。 */
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [actionError, setActionError] = useState<Failure & { message: string } | null>(null);
  const [overwrite, setOverwrite] = useState<{ message: string; publicRevision: number } | null>(null);
  const [published, setPublished] = useState(false);
  /** 「以我的內容取代」的進度與失敗原因；顯示在衝突提示裡，和有沒有未存內容無關。 */
  const [replacing, setReplacing] = useState(false);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  /** 發布時因已刪除而略過的分類與標籤。 */
  const [skipped, setSkipped] = useState<string[]>([]);
  const [version, setVersion] = useState(0);
  const inFlight = useRef(false);

  const dirty = json !== saved.json;
  // 儲存中即使內容改回原樣，送出中的版本仍會覆蓋草稿
  const unsaved = useUnsavedChanges(dirty || busy === "save");

  /** 期間已有請求時直接略過；該請求結束後自動儲存會再排程。 */
  async function exclusively<T>(kind: NonNullable<typeof busy>, work: () => Promise<T>): Promise<T | undefined> {
    if (inFlight.current) return undefined;
    inFlight.current = true;
    setBusy(kind);
    try {
      return await work();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  /** 回傳是否已儲存；有給 `report` 時失敗原因交給它，不寫入一般的儲存失敗訊息。 */
  async function write(revision: number, report?: (message: string) => void): Promise<boolean> {
    setFailure(null);
    const body = `{"content":${json},"revision":${revision},"publicRevision":${base}}`;
    const result = await request<DraftMeta & { publicRevision?: number }>(url, `${noun}儲存失敗`, "PUT", body);
    if ("data" in result) {
      setSaved({ json, ...result.data });
      if (result.data.publicRevision !== undefined) setBase(result.data.publicRevision);
      setConflict(null);
      setActionError(null);
      setPublished(false);
      setSkipped([]);
      setVersion((value) => value + 1);
    } else if (result.status === 412) {
      setConflict(result.message);
      report?.("對方又更新了草稿，請再試一次。");
    } else if (result.code === POST_NOT_PUBLIC_CODE) {
      setUnavailable(result.message);
      report?.(result.message);
    } else if (report) report(result.message);
    else if (result.status === 429) setFailure({ json, message: paused ? "儲存次數過多，請稍後再試。" : "儲存次數過多，稍後會自動重試。", throttled: true });
    else setFailure({ json, message: result.message, field: result.field });
    return "data" in result;
  }

  const save = () => exclusively("save", () => write(saved.revision));
  const autosave = useEffectEvent(save);

  // 被限流時固定延後重試，期間的編輯不重新計時也不提早送出
  const throttled = dirty && !conflict && !unavailable && !paused && failure?.throttled === true;
  useEffect(() => {
    if (!throttled) return;
    const timer = setTimeout(() => void autosave(), THROTTLE_RETRY_MS);
    return () => clearTimeout(timer);
  }, [throttled, failure]);

  // 同一份內容儲存失敗後不自動重送，等使用者重試或繼續編輯
  const waiting = dirty && !busy && !conflict && !unavailable && !paused && !throttled && failure?.json !== json;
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
    replacing,
    replaceError,
    unavailable,
    actionError: actionError?.message ?? null,
    /** 發布被拒的原因代碼，供畫面移到要處理的欄位。 */
    actionErrorCode: actionError?.code ?? null,
    actionErrorField: actionError?.field ?? null,
    problems: actionError?.problems ?? [],
    failureField: failure?.field ?? null,
    overwrite,
    published,
    skipped,
    version,
    revision: saved.revision,
    hasDraft: saved.revision > 0,
    editorName: saved.editorName,
    updatedAt: saved.updatedAt,
    // 較早內容的失敗訊息不蓋過目前的暫停說明
    failure: !dirty ? null : failure?.json === json ? failure.message : paused ?? failure?.message ?? null,
    /** 目前內容會移除格式而暫停自動儲存；儲存失敗期間仍為 true。 */
    paused: paused !== null,
    unsaved,
    save,
    dismissOverwrite: () => setOverwrite(null),

    /** 發布後不再需要帶在草稿裡的欄位：自已儲存的內容移除，呼叫端同時自畫面內容移除，不算修改。 */
    forget(keys: readonly string[]) {
      setSaved((value) => {
        const content = JSON.parse(value.json);
        for (const key of keys) delete content[key];
        return { ...value, json: JSON.stringify(content) };
      });
    },

    /** 直接儲存的內容已公開：以該內容為已儲存的狀態，之後的輸入視為尚未儲存的草稿。 */
    start(content: object, publicRevision: number) {
      setSaved({ json: JSON.stringify(content), revision: 0, editorName: null, updatedAt: null });
      setBase(publicRevision);
    },

    /** 取得對方的修訂號後，以畫面上的內容覆寫。 */
    replaceWithMine: () => exclusively("save", async () => {
      setReplaceError(null);
      setReplacing(true);
      try {
        const latest = await request<DraftMeta | null>(url, `${noun}讀取失敗`, "GET");
        if ("data" in latest) await write(latest.data?.revision ?? 0, setReplaceError);
        else setReplaceError(latest.message);
      } finally {
        setReplacing(false);
      }
    }),

    /** confirm 是使用者同意取代的公開版本號。 */
    publish: (confirm?: number) => exclusively("publish", async () => {
      setActionError(null);
      const result = await request<{ publicRevision: number; publishedAt?: string | null; skippedCategories?: string[]; skippedTags?: string[] }>(
        `${url}/publish`, "發布失敗", "POST", JSON.stringify({ revision: saved.revision, publicRevision: base, confirm, published: expectedPublished }),
      );
      setOverwrite(null);
      if ("data" in result) {
        const { publicRevision, publishedAt } = result.data;
        setBase(publicRevision);
        setSaved((value) => ({ json: fillPublishedAt(value.json, publishedAt), revision: 0, editorName: null, updatedAt: null }));
        setPublished(true);
        setSkipped([...(result.data.skippedCategories ?? []), ...(result.data.skippedTags ?? [])]);
        setVersion((value) => value + 1);
        onPublicChanged?.(true, publishedAt);
      } else if (result.status === 428) {
        setOverwrite({ message: result.message, publicRevision: result.publicRevision! });
        onPublicChanged?.(false);
      }
      else if (result.status === 412) {
        setConflict(result.message);
        if (result.code === PUBLISH_STATE_CHANGED_CODE) onPublicChanged?.(false);
      }
      else if (result.code === POST_NOT_PUBLIC_CODE) setUnavailable(result.message);
      else setActionError(result);
    }),

    discard: () => exclusively("discard", async () => {
      setActionError(null);
      const result = await request(url, `捨棄${noun}失敗`, "DELETE", JSON.stringify({ revision: saved.revision }));
      // 重新載入即回到目前公開的內容
      if ("data" in result) {
        leaveReloadNotice(`已捨棄${noun}`);
        unsaved.reloadDiscardingChanges();
      } else if (result.status === 412) setConflict(result.message);
      else setActionError(result);
    }),
  };
}

export type Draft = ReturnType<typeof useDraft>;
