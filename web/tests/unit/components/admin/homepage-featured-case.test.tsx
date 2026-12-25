import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { SectionFields } from "@/components/admin/homepage/section-fields";
import { DEFAULT_HOMEPAGE } from "@/modules/site-appearance/domain/homepage";

const base = DEFAULT_HOMEPAGE.sections.find(({ key }) => key === "cases")!;
const cases = [{ id: "c1", title: "公開案例甲" }, { id: "c2", title: "公開案例乙" }];
const show = (caseId: string, extra: object = {}) => {
  const update = vi.fn();
  render(<SectionFields section={{ ...base, caseId }} update={update} categories={[]} posts={[]} cases={cases} {...extra} />);
  return update;
};

describe("後台的精選案例設定", () => {
  it("只能從已公開的案例中指定一筆", async () => {
    const update = show("");
    expect(screen.getByText(/未指定案例，前台不顯示/)).toBeVisible();

    await userEvent.selectOptions(screen.getByLabelText("指定案例"), "c2");

    expect(update).toHaveBeenCalledWith({ caseId: "c2" });
  });

  it("目前指定的案例不可公開時保留選取並說明原因", () => {
    show("gone", { caseProblem: { id: "gone", reason: "指定的案例已刪除" } });

    expect(screen.getByLabelText("指定案例")).toHaveValue("gone");
    expect(screen.getByText(/指定的案例已刪除/)).toBeVisible();
  });

  it("指定的案例不在可選清單但沒有問題時（超過清單上限），不誤報", () => {
    show("c-older", { caseProblem: null });

    expect(screen.getByLabelText("指定案例")).toHaveValue("c-older");
    expect(screen.queryByText(/前台不顯示/)).toBeNull();
    expect(screen.queryByText(/未公開/)).toBeNull();
  });

  it("案例頁關閉時說明整區不顯示", () => {
    show("c1", { casesClosed: true });

    expect(screen.getByText(/案例頁已關閉/)).toBeVisible();
  });
});
