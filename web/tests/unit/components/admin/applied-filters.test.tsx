import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { AppliedFilters } from "@/components/admin/traffic/applied-filters";

const show = (filters: string[]) => (
  <AppliedFilters current={filters.join()}>
    {filters.map((name) => <a key={name} href={`#${name}`}>{name}</a>)}
    <a href="#clear">全部清除</a>
  </AppliedFilters>
);

it("取消的條件消失後，焦點移到「已套用的條件」", async () => {
  const { rerender } = render(show(["來源", "裝置"]));
  await userEvent.click(screen.getByRole("link", { name: "來源" }));
  rerender(show(["裝置"]));
  expect(screen.getByRole("group", { name: "已套用的條件" })).toHaveFocus();
});

it("仍在畫面上的連結保留焦點", async () => {
  const { rerender } = render(show(["來源"]));
  await userEvent.click(screen.getByRole("link", { name: "全部清除" }));
  rerender(show([]));
  expect(screen.getByRole("link", { name: "全部清除" })).toHaveFocus();
});

it("由其他地方改變條件時不移動焦點", () => {
  const { rerender } = render(show([]));
  rerender(show(["來源"]));
  expect(document.body).toHaveFocus();
});
