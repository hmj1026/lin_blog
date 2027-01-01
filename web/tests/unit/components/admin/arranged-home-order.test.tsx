import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { ArrangedHome } from "@/components/admin/homepage/arranged-home";
import { UploadPermissionProvider } from "@/components/admin/upload-permission";
import { type LayoutArrangement, type LayoutBlockKey, type SectionExtras } from "@/modules/site-appearance/client";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";
import type { ToolChoice } from "@/components/admin/homepage/arranged-home";

const ORDER: LayoutBlockKey[] = ["hero", "content", "services", "cases", "tools", "about", "life"];

function setup({ tools = [], extras: initialExtras = {} }: { tools?: ToolChoice[]; extras?: SectionExtras } = {}) {
  const initial: LayoutArrangement = {
    blocks: ORDER.map((key) => ({ key, enabled: true })), palette: "forest", options: { showLatest: true },
  };
  const latest = vi.fn<(value: LayoutArrangement) => void>();
  const onExtras = vi.fn<(patch: SectionExtras) => void>();
  function Harness() {
    const [arrangement, setArrangement] = useState(initial);
    const [extras, setExtras] = useState(initialExtras);
    return (
      <ArrangedHome layout="V9" arrangement={arrangement} onArrangement={(next) => { latest(next); setArrangement(next); }}
        sections={DEFAULT_HOMEPAGE.sections} updateSection={vi.fn()} extras={extras}
        onExtras={(patch) => { onExtras(patch); setExtras((value) => ({ ...value, ...patch })); }}
        services={[]} tools={tools} openKey="tools" toggle={vi.fn()} categories={[]} posts={[]} />
    );
  }
  render(<UploadPermissionProvider canUpload={false}><Harness /></UploadPermissionProvider>);
  return { initial, current: () => latest.mock.calls.at(-1)![0], chosen: () => onExtras.mock.calls.at(-1)![0].tools!.toolIds };
}

const press = (name: string, times = 1) => {
  for (let count = 0; count < times; count += 1) fireEvent.click(screen.getByLabelText(name));
};

describe("V9 區塊順序", () => {
  it("七個區塊都能移動，含行銷工具箱", () => {
    const { initial, current } = setup();
    press("上移行銷工具箱", 2);
    expect(current().blocks.map(({ key }) => key)).toEqual(["hero", "content", "tools", "services", "cases", "about", "life"]);
    press("下移行銷工具箱", 2);
    expect(current()).toEqual(initial);
  });
});

describe("首頁工具挑選", () => {
  const tools = [
    { id: "t1", name: "預算試算", published: true }, { id: "t2", name: "準備清單", published: true },
    { id: "t3", name: "指令庫", published: true }, { id: "t4", name: "下載模板", published: true },
    { id: "t5", name: "舊工具", published: false },
  ];
  const extras = (toolIds: string[]): SectionExtras => ({ tools: { eyebrow: "", title: "", description: "", links: [], toolIds } });
  const picker = () => within(screen.getByRole("group", { name: /要列出的工具/ }));

  it("只能勾選已上架的工具，最多 3 個", () => {
    const { chosen } = setup({ tools });
    expect(picker().queryByRole("checkbox", { name: "舊工具" })).toBeNull();
    for (const name of ["預算試算", "準備清單", "指令庫"]) fireEvent.click(picker().getByRole("checkbox", { name }));
    expect(chosen()).toEqual(["t1", "t2", "t3"]);
    expect(picker().getByRole("checkbox", { name: "下載模板" })).toBeDisabled();
  });

  it("已挑選但下架或刪除的工具標明並可移除", () => {
    const { chosen } = setup({ tools, extras: extras(["t5", "gone"]) });
    expect(picker().getByText("舊工具（已下架）")).toBeInTheDocument();
    expect(picker().getByText("已刪除或不存在的工具")).toBeInTheDocument();
    press("移除舊工具（已下架）");
    expect(chosen()).toEqual(["gone"]);
  });

  it("可以填寫標題與說明", () => {
    const { chosen } = setup({ tools });
    fireEvent.change(screen.getByLabelText("行銷工具箱標題"), { target: { value: "拿去用" } });
    expect(chosen()).toEqual([]);
    expect(screen.getByLabelText("行銷工具箱標題")).toHaveValue("拿去用");
    expect(screen.getByLabelText("行銷工具箱說明")).toBeInTheDocument();
  });
});
