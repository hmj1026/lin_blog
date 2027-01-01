import type { Dispatch, SetStateAction } from "react";
import { NAV_ITEM_PATHS, type NavItemKey, type NavItemSetting, type PageSwitches } from "@/modules/site-appearance/client";
import { MoveButtons } from "./move-buttons";

type Switch = { key: keyof PageSwitches; label: string };
type SwitchState = { switches: PageSwitches; onSwitch: Dispatch<SetStateAction<PageSwitches>> };

/** 由頁面開關控制的導覽項目。文章總覽與關於我沒有另外的顯示選項。 */
const NAV_SWITCHES: Partial<Record<NavItemKey, Switch>> = {
  blog: { key: "showBlogLink", label: "文章總覽：顯示在導覽" },
  about: { key: "showAbout", label: "關於我：公開頁面並顯示在導覽" },
  cases: { key: "showCases", label: "實戰案例：公開案例頁" },
};

/** 開啟了導覽仍不會顯示的原因。 */
const HIDDEN_WHEN: Partial<Record<NavItemKey, string>> = { tools: "沒有上架工具時不會顯示" };

function SwitchBox({ item, switches, onSwitch }: SwitchState & { item: Switch }) {
  return (
    <label><input type="checkbox" checked={switches[item.key]}
      onChange={(e) => onSwitch((previous) => ({ ...previous, [item.key]: e.target.checked }))} /> {item.label}</label>
  );
}

const ROW = "flex flex-wrap items-center gap-4 rounded-lg border border-line bg-surface p-4";

/** 頁首：導覽項目的名稱、順序與開關，以及搜尋入口。 */
export function NavigationFields({ navItems, onChange, ...state }: SwitchState & {
  navItems: NavItemSetting[]; onChange: Dispatch<SetStateAction<NavItemSetting[]>>;
}) {
  return (
    <>
      <div id="navigation-switches" tabIndex={-1} className="scroll-mt-20 space-y-1">
        <h2 className="text-xl font-semibold">導覽項目</h2>
        <p>文章總覽、關於我、實戰案例與搜尋入口的開關適用所有版型，發布後生效。經典版的頁首不在草稿預覽中，其他項目只會列出服務項目。</p>
      </div>
      {navItems.map((item, index) => {
        const path = NAV_ITEM_PATHS[item.key];
        const pageSwitch = NAV_SWITCHES[item.key];
        /** 依固定識別碼更新，避免排序後寫入錯誤項目。 */
        const update = (patch: Partial<NavItemSetting>) => (
          onChange((previous) => previous.map((nav) => nav.key === item.key ? { ...nav, ...patch } : nav))
        );
        return (
          <div key={item.key} className={ROW}>
            <label className="grow">{path} 導覽名稱
              <input required pattern=".*\S.*" maxLength={20} value={item.label} aria-invalid={!item.label.trim()} onChange={(e) => update({ label: e.target.value })} />
              {!item.label.trim() && <span role="alert" className="text-danger">導覽名稱必填</span>}
            </label>
            {pageSwitch && <SwitchBox item={pageSwitch} {...state} />}
            {item.key !== "blog" && item.key !== "about" && <label><input type="checkbox" aria-label={"顯示" + path} checked={item.enabled}
              onChange={(e) => update({ enabled: e.target.checked })} /> 顯示在導覽（{HIDDEN_WHEN[item.key] ?? "頁面未發布時不會顯示"}）</label>}
            <MoveButtons name={item.label || path} items={navItems} index={index} onChange={onChange} />
          </div>
        );
      })}
      <div className={ROW}><SwitchBox item={{ key: "showSearchEntry", label: "搜尋入口：顯示在頁首" }} {...state} /></div>
    </>
  );
}

/** 頁尾的顯示開關；內容分別在站點設定與電子報編輯。 */
export function FooterFields({ newsletterClosed, ...state }: SwitchState & { newsletterClosed: boolean }) {
  return (
    <>
      <div id="footer-switches" tabIndex={-1} className="scroll-mt-20 space-y-1">
        <h2 className="text-xl font-semibold">頁尾</h2>
        <p>社群網址在「站點設定」編輯，電子報的總開關與文案在「電子報」編輯。</p>
      </div>
      <div className={ROW}><SwitchBox item={{ key: "showFooterSocial", label: "社群連結：顯示在頁尾" }} {...state} /></div>
      <div className={ROW}>
        <SwitchBox item={{ key: "showFooterNewsletter", label: "電子報訂閱：顯示在頁尾" }} {...state} />
        <p className="w-full text-base-300">只有編輯風的頁尾有訂閱表單；文章內頁與經典版首頁的表單不受影響。</p>
        {newsletterClosed && state.switches.showFooterNewsletter
          && <p className="w-full text-warning">電子報的總開關目前關閉，前台不顯示任何訂閱表單。</p>}
      </div>
    </>
  );
}
