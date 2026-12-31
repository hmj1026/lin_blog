"use client";

import { useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Button } from "@/components/ui/button";
import {
  PREVIEW_VIEWS, readPreviewSelection, readPreviewStatus, sendPreviewLocate, type PreviewTarget, type PreviewView,
} from "@/lib/preview-selection";
import type { DraftPage } from "@/modules/page-drafts/client";

const DEVICES = { desktop: { label: "桌機", width: 1280 }, mobile: { label: "手機", width: 390 } } as const;
const VIEWPORT_HEIGHT = 640;

export type DraftPreviewHandle = { locate: (view: PreviewView, placement: string) => void };

type LayoutOption = { key: string; label: string };

/**
 * 嵌入草稿預覽頁。version 改變時重新載入：瀏覽器在新內容到達前保留目前畫面，載入後回到原捲動位置。
 * 首次載入或切換版型完成前呼叫 reload() 無效，會停在儲存前的內容，因此等載入完成再更新。
 */
export function DraftPreview({ page, version, stale = false, layouts = [], viewLayout, views = false, homeNote, onSelect, ref }: {
  page: DraftPage;
  /** 首頁預覽的版型不是公開版型時的原因。 */
  homeNote?: string;
  version: number;
  /** 畫面上有尚未存進草稿的內容；「看位置」等儲存並重新載入後才送出。 */
  stale?: boolean;
  /** 首頁可預覽的版型，第一個是預設。 */
  layouts?: LayoutOption[];
  /** 首頁以外的頁面預設使用的版型；不一定在首頁的清單裡。 */
  viewLayout?: LayoutOption;
  /** 是否可切換預覽的頁面（首頁草稿）。 */
  views?: boolean;
  ref?: Ref<DraftPreviewHandle>;
  /** 點選預覽畫面中的部分。 */
  onSelect?: (target: PreviewTarget) => void;
}) {
  const [device, setDevice] = useState<keyof typeof DEVICES>("desktop");
  /** 使用者在下拉選單選的版型；沒選過就用各頁面的預設。 */
  const [picked, setPicked] = useState<string>();
  const defaults = `${layouts[0]?.key} ${viewLayout?.key}`;
  const [preferred, setPreferred] = useState(defaults);
  const [view, setView] = useState<PreviewView>("home");
  /** 預覽回覆有沒有找到「看位置」的圖片；還沒回覆時是 null。 */
  const [found, setFound] = useState<boolean | null>(null);
  /** 等預覽回覆的「看位置」；儲存、換頁或重新載入期間，完成後才送出。 */
  const pending = useRef<string | null>(null);
  const navigating = useRef(false);
  const [available, setAvailable] = useState<number>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const scroll = useRef(0);
  const reloading = useRef(false);
  const loaded = useRef(version);
  const { width } = DEVICES[device];
  const inner = view !== "home" && viewLayout;
  const options = inner ? [inner, ...layouts.filter(({ key }) => key !== inner.key)] : layouts;
  // 下拉選單顯示的就是送給預覽的版型
  const layout = options.some(({ key }) => key === picked) ? picked : options[0]?.key;
  const query = new URLSearchParams({ ...(layout && { layout }), ...(view !== "home" && { view }) }).toString();

  // 草稿改選版型後，預覽跟著換
  if (defaults !== preferred) {
    setPreferred(defaults);
    setPicked(undefined);
  }

  function flush() {
    const target = frame.current?.contentWindow;
    if (pending.current && target && !stale && !navigating.current && !reloading.current) sendPreviewLocate(target, pending.current);
  }

  // 換版型或頁面：從頂端開始，載入完成前不送出捲動要求
  const shown = useRef(query);
  useLayoutEffect(() => {
    if (shown.current === query) return;
    shown.current = query;
    scroll.current = 0;
    reloading.current = false;
    navigating.current = true;
  }, [query]);

  useImperativeHandle(ref, () => ({
    locate(next, placement) {
      pending.current = placement;
      setFound(null);
      if (next !== view) setView(next);
      else flush();
    },
  }));
  const scale = available ? Math.min(1, available / width) : 1;

  function syncPreview(reason: "load" | "version", onReady?: () => void) {
    if (reason === "version" && (failed || loaded.current === version)) return;
    const iframe = frame.current;
    const inner = iframe?.contentWindow;
    if (!inner) return;
    try {
      if (inner.location.href !== iframe.src) return;
      if (loaded.current !== version) {
        // 載入途中沿用上次記住的位置。
        if (reason === "version" && !reloading.current) scroll.current = inner.scrollY;
        loaded.current = version;
        reloading.current = true;
        inner.location.reload();
        return;
      }
      // 首次載入時本來就在頂端；預覽在 load 前就能捲到指定位置，不可蓋掉
      if (reloading.current || navigating.current) inner.scrollTo(0, scroll.current);
      reloading.current = false;
      navigating.current = false;
      onReady?.();
      flush();
    } catch (error) {
      // 瀏覽器可能以跨來源的錯誤頁取代預覽。
      if (!(error instanceof DOMException && error.name === "SecurityError")) throw error;
      queueMicrotask(() => setFailed(true));
    }
  }
  const refresh = useEffectEvent(() => syncPreview("version"));
  useEffect(() => refresh(), [version]);
  // 內容改回已儲存的值時不會重新載入，在這裡送出等待中的要求；須排在重新載入之後
  const resume = useEffectEvent(flush);
  useEffect(() => { if (!stale) resume(); }, [stale]);

  const receive = useEffectEvent((event: MessageEvent) => {
    const target = readPreviewSelection(event, frame.current?.contentWindow);
    if (target) onSelect?.(target);
    const status = readPreviewStatus(event, frame.current?.contentWindow);
    // 預覽頁掛載完成可能晚於 load
    if (status?.type === "ready") flush();
    if (status?.type === "located" && status.placement === pending.current) {
      pending.current = null;
      setFound(status.found);
    }
  });
  useEffect(() => {
    const listener = (event: MessageEvent) => receive(event);
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, []);

  useEffect(() => {
    if (!container.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);

  return (
    <section aria-label="預覽" className="min-w-0 space-y-3 admin-card p-4">
      {/* 寬度按鈕固定與標題同一行，下拉選單放不下時自行換行 */}
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold text-primary">預覽</h2>
        <div className="flex shrink-0 gap-2 whitespace-nowrap">
          {(Object.keys(DEVICES) as Array<keyof typeof DEVICES>).map((key) => (
            <Button key={key} type="button" size="sm" variant={key === device ? "primary" : "secondary"} aria-pressed={key === device}
              onClick={() => setDevice(key)}>
              {DEVICES[key].label}
            </Button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {options.length > 1 && (
          <label className="text-sm">版型
            <select className="ml-2 admin-input" value={layout} onChange={(event) => setPicked(event.target.value)}>
              {options.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        )}
        {views && (
          <label className="text-sm">頁面
            <select className="ml-2 admin-input" value={view} onChange={(event) => setView(event.target.value as PreviewView)}>
              {Object.entries(PREVIEW_VIEWS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        )}
      </div>
      {homeNote && view === "home" && <p className="text-sm text-base-300">{homeNote}</p>}
      <p className="text-sm text-base-300">顯示已儲存的草稿，只有後台看得到；{onSelect ? "點畫面上的區塊即可編輯，連結不會開啟。" : "其中的連結不會開啟。"}</p>
      <p role="status" className="text-sm text-warning">
        {found === false && "預覽中找不到這個位置；目前版型可能不顯示它，或這個頁面尚未公開。"}
        {/* 畫面上的標示在預覽框內，另外告知螢幕閱讀器 */}
        {found && <span className="sr-only">已在預覽中標示這張圖片。</span>}
      </p>
      {failed && (
        <div className="space-y-2">
          <p role="status">預覽載入失敗，仍可繼續編輯。</p>
          <Button type="button" size="sm" onClick={() => {
            loaded.current = version;
            reloading.current = true;
            setAttempt(value => value + 1);
          }}>重新載入預覽</Button>
        </div>
      )}
      <div hidden={failed} ref={container} className="w-full overflow-hidden rounded-lg border border-line" style={{ height: VIEWPORT_HEIGHT }}>
        <iframe
          key={attempt}
          ref={frame}
          title="草稿預覽"
          // 不允許表單送出、開新視窗與導向整個後台
          sandbox="allow-scripts allow-same-origin"
          src={`/admin/preview/${page}${query ? `?${query}` : ""}`}
          className="mx-auto block origin-top-left bg-surface"
          style={{ width, height: VIEWPORT_HEIGHT / scale, transform: `scale(${scale})` }}
          onLoad={() => syncPreview("load", () => setFailed(false))}
        />
      </div>
    </section>
  );
}
