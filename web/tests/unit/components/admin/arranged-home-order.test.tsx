import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ArrangedHome } from "@/components/admin/homepage/arranged-home";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { ARRANGEMENT_DECLARATIONS, type LayoutArrangement, type LayoutBlockKey } from "@/modules/site-appearance/client";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

const declared = ARRANGEMENT_DECLARATIONS.V9.closedBlocks;
/** 測試用：改變尚未開放的區塊，涵蓋目前宣告以外的排列。 */
const close = (closedBlocks: readonly LayoutBlockKey[]) => Object.assign(ARRANGEMENT_DECLARATIONS.V9, { closedBlocks });
afterEach(() => close(declared));

const LABELS: Record<string, LayoutBlockKey> = { 文章內容: "content", 專業服務: "services", 實戰案例: "cases", 關於: "about", 生活靈感: "life" };

function setup(order: LayoutBlockKey[], closed: LayoutBlockKey[]) {
  close(closed);
  const initial: LayoutArrangement = {
    blocks: order.map((key) => ({ key, enabled: !closed.includes(key) })), palette: "forest", options: { showLatest: true },
  };
  const latest = vi.fn<(value: LayoutArrangement) => void>();
  function Harness() {
    const [arrangement, setArrangement] = useState(initial);
    return (
      <ArrangedHome layout="V9" arrangement={arrangement} onArrangement={(next) => { latest(next); setArrangement(next); }}
        sections={DEFAULT_HOMEPAGE.sections} updateSection={vi.fn()} extras={{}} onExtras={vi.fn()} services={[]}
        openKey={null} toggle={vi.fn()} categories={[]} posts={[]} />
    );
  }
  render(<UploadPermissionProvider canUpload={false}><Harness /></UploadPermissionProvider>);
  return { initial, current: () => latest.mock.calls.at(-1)![0] };
}

const press = (name: string, times = 1) => {
  for (let count = 0; count < times; count += 1) fireEvent.click(screen.getByLabelText(name));
};
const keys = ({ blocks }: LayoutArrangement) => blocks.map(({ key }) => key);
const shown = () => screen.getAllByRole("heading", { level: 3 }).map((item) => item.textContent!);

const CASES: Array<[string, LayoutBlockKey[], LayoutBlockKey[]]> = [
  ["中間", ["hero", "content", "services", "cases", "tools", "about", "life"], ["tools"]],
  ["最前", ["tools", "hero", "content", "services", "cases", "about", "life"], ["tools"]],
  ["最後", ["hero", "content", "services", "cases", "about", "life", "tools"], ["tools"]],
  ["連續兩個在中間", ["hero", "content", "services", "tools", "about", "cases", "life"], ["tools", "about"]],
  ["連續兩個在最前", ["tools", "about", "hero", "content", "services", "cases", "life"], ["tools", "about"]],
  ["連續兩個在最後", ["hero", "content", "services", "cases", "life", "tools", "about"], ["tools", "about"]],
];

describe("有未開放區塊時調整順序", () => {
  it.each(CASES)("隱藏區塊在%s：上移兩次再下移兩次回到原順序", (_name, order, closed) => {
    const { initial, current } = setup(order, closed);
    press("上移實戰案例", 2);
    press("下移實戰案例", 2);
    expect(current()).toEqual(initial);
  });

  it.each(CASES)("隱藏區塊在%s：每次移動剛好移動一個看得見的位置，隱藏區塊不動", (_name, order, closed) => {
    const { current } = setup(order, closed);
    const before = shown();
    const at = before.indexOf("實戰案例");
    press("上移實戰案例");
    const expected = [...before];
    [expected[at - 1], expected[at]] = [expected[at], expected[at - 1]];
    expect(shown()).toEqual(expected);
    expect(keys(current()).filter((key) => !closed.includes(key))).toEqual(expected.map((name) => ({ ...LABELS, 主視覺: "hero" })[name]));
    for (const key of closed) expect(keys(current()).indexOf(key)).toBe(order.indexOf(key));
    expect(current().blocks.filter(({ key }) => closed.includes(key)).every(({ enabled }) => !enabled)).toBe(true);
  });
});
