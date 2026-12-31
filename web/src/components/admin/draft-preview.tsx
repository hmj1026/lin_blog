"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { readPreviewSelection, type PreviewTarget } from "@/lib/preview-selection";
import type { DraftPage } from "@/modules/page-drafts/client";

const DEVICES = { desktop: { label: "桌機", width: 1280 }, mobile: { label: "手機", width: 390 } } as const;
const VIEWPORT_HEIGHT = 640;

/**
 * 嵌入草稿預覽頁。version 改變時重新載入：瀏覽器在新內容到達前保留目前畫面，載入後回到原捲動位置。
 * 首次載入或切換版型完成前呼叫 reload() 無效，會停在儲存前的內容，因此等載入完成再更新。
 */
export function DraftPreview({ page, version, layouts = [], onSelect }: {
  page: DraftPage;
  version: number;
  layouts?: Array<{ key: string; label: string }>;
  /** 點選預覽畫面中的部分。 */
  onSelect?: (target: PreviewTarget) => void;
}) {
  const [device, setDevice] = useState<keyof typeof DEVICES>("desktop");
  const [layout, setLayout] = useState(layouts[0]?.key);
  const [available, setAvailable] = useState<number>();
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const scroll = useRef(0);
  const reloading = useRef(false);
  const loaded = useRef(version);
  const { width } = DEVICES[device];
  const scale = available ? Math.min(1, available / width) : 1;

  function reload(view: Window) {
    loaded.current = version;
    reloading.current = true;
    view.location.reload();
  }
  const refresh = useEffectEvent(() => {
    const view = frame.current?.contentWindow;
    if (loaded.current === version || !view || view.location.href !== frame.current?.src) return;
    // 上一次重新載入還沒完成時，目前的捲動位置不是使用者停留的位置
    if (!reloading.current) scroll.current = view.scrollY;
    reload(view);
  });
  useEffect(() => refresh(), [version]);

  const receive = useEffectEvent((event: MessageEvent) => {
    const target = readPreviewSelection(event, frame.current?.contentWindow);
    if (target) onSelect?.(target);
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
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold text-primary">預覽</h2>
        {layouts.length > 1 && (
          <label className="text-sm">版型
            <select className="ml-2 admin-input" value={layout} onChange={(event) => { scroll.current = 0; reloading.current = false; setLayout(event.target.value); }}>
              {layouts.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
        )}
        {(Object.keys(DEVICES) as Array<keyof typeof DEVICES>).map((key) => (
          <Button key={key} type="button" size="sm" variant={key === device ? "primary" : "secondary"} aria-pressed={key === device}
            onClick={() => setDevice(key)}>
            {DEVICES[key].label}
          </Button>
        ))}
      </div>
      <p className="text-sm text-base-300">顯示已儲存的草稿，只有後台看得到；{onSelect ? "點畫面上的區塊即可編輯，連結不會開啟。" : "其中的連結不會開啟。"}</p>
      <div ref={container} className="w-full overflow-hidden rounded-lg border border-line" style={{ height: VIEWPORT_HEIGHT }}>
        <iframe
          ref={frame}
          title="草稿預覽"
          // 不允許表單送出、開新視窗與導向整個後台
          sandbox="allow-scripts allow-same-origin"
          src={`/admin/preview/${page}${layout ? `?layout=${layout}` : ""}`}
          className="mx-auto block origin-top-left bg-surface"
          style={{ width, height: VIEWPORT_HEIGHT / scale, transform: `scale(${scale})` }}
          onLoad={() => {
            const view = frame.current?.contentWindow;
            if (!view) return;
            if (loaded.current !== version) return reload(view);
            reloading.current = false;
            view.scrollTo(0, scroll.current);
          }}
        />
      </div>
    </section>
  );
}
