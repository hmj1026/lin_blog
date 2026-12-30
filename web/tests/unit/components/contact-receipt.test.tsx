import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it } from "vitest";
import { ContactReceipt } from "@/components/contact/contact-receipt";
import { saveContactReceipt } from "@/lib/contact-receipt";

beforeEach(() => sessionStorage.clear());

it("顯示站方訊息並移動焦點，重新整理仍看得到", () => {
  saveContactReceipt("已收到\n三天內回覆");
  render(<ContactReceipt />).unmount();
  render(<ContactReceipt />);
  expect(screen.getByRole("status")).toHaveTextContent("已收到 三天內回覆");
  expect(screen.getByRole("status")).toHaveFocus();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("謝謝你的來信");
});

it("直接開啟時不顯示已收到；伺服器輸出不先下結論", () => {
  render(<ContactReceipt />);
  expect(screen.getByRole("status")).toHaveTextContent("這裡沒有剛送出的聯絡");
  expect(screen.getByRole("status")).not.toHaveFocus();
  expect(screen.getByRole("link", { name: "前往合作聯絡" })).toHaveAttribute("href", "/contact");
  expect(renderToString(<ContactReceipt />)).not.toMatch(/沒有剛送出|謝謝/);
});
