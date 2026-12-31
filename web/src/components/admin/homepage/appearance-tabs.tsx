import { useEffect, useRef, type KeyboardEvent } from "react";
import { PlainButton } from "@/components/ui/button";
import { APPEARANCE_TAB_KEYS, APPEARANCE_TABS, type AppearanceTab } from "./appearance-tab-keys";

/**
 * 同一份草稿的三個頁籤。換頁籤會改網址，因此方向鍵只移動焦點，按 Enter 或空白鍵才切換。
 */
export function AppearanceTabs({ current, onSelect }: { current: AppearanceTab; onSelect: (tab: AppearanceTab) => void }) {
  const list = useRef<HTMLDivElement>(null);

  // 窄畫面讓目前頁籤留在可視範圍；只捲動頁籤列
  useEffect(() => {
    const tab = list.current?.querySelector<HTMLElement>("[aria-selected=true]");
    if (list.current && tab) list.current.scrollLeft = tab.offsetLeft - (list.current.clientWidth - tab.offsetWidth) / 2;
  }, [current]);

  function move(event: KeyboardEvent<HTMLDivElement>) {
    const tabs = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")];
    const index = tabs.indexOf(event.target as HTMLElement);
    const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[(next + tabs.length) % tabs.length].focus();
  }

  return (
    <div ref={list} role="tablist" aria-label="外觀與首頁" onKeyDown={move} className="relative flex overflow-x-auto border-b border-line">
      {APPEARANCE_TAB_KEYS.map((key) => (
        <PlainButton key={key} type="button" role="tab" id={`tab-${key}`} aria-selected={key === current} aria-controls={`panel-${key}`}
          tabIndex={key === current ? 0 : -1} onClick={() => onSelect(key)}
          // 頁籤列可橫向捲動，焦點框畫在按鈕內才不會被裁掉
          className={`min-h-11 shrink-0 whitespace-nowrap border-b-2 focus-visible:!-outline-offset-2 px-4 text-sm font-semibold ${
            key === current ? "border-brand text-purple" : "border-transparent text-base-300 hover:text-primary"
          }`}>
          {APPEARANCE_TABS[key]}
        </PlainButton>
      ))}
    </div>
  );
}
