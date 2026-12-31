import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { CaseSummary } from "@/components/case-summary";

const info = {
  industry: { name: "醫療服務", slug: "medical" },
  metrics: [{ name: "觸及", value: "+804", period: "2026 上半年", basis: "平台後台" }],
  brandName: "公開品牌",
  cover: null,
};

describe("案例內頁的案例資料", () => {
  it("顯示產業、公開的品牌名稱、指標的期間與口徑，並提供合作聯絡連結", () => {
    render(<CaseSummary info={info} contactHref="/contact" />);

    const summary = screen.getByRole("region", { name: "案例摘要" });
    expect(summary).toHaveTextContent("醫療服務");
    expect(summary).toHaveTextContent("公開品牌");
    const metric = within(screen.getByRole("list", { name: "成果指標" })).getByRole("listitem");
    expect(metric).toHaveTextContent("+804");
    expect(metric).toHaveTextContent("統計期間：2026 上半年");
    expect(metric).toHaveTextContent("口徑：平台後台");
    expect(screen.getByRole("link", { name: "合作聯絡" })).toHaveAttribute("href", "/contact");
  });

  it("沒有公開指標時不顯示指標區，聯絡頁未發布時不顯示連結", () => {
    render(<CaseSummary info={{ industry: null, metrics: [], brandName: null, cover: null }} contactHref={null} />);

    expect(screen.queryByRole("list", { name: "成果指標" })).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("region", { name: "案例摘要" })).toHaveTextContent("客戶名稱已匿名");
  });

  it("口徑沒有填寫時不顯示該行", () => {
    render(<CaseSummary info={{ ...info, metrics: [{ ...info.metrics[0], basis: "" }] }} contactHref={null} />);

    expect(screen.getByRole("listitem")).toHaveTextContent("統計期間：2026 上半年");
    expect(screen.getByRole("listitem")).not.toHaveTextContent("口徑");
  });
});
