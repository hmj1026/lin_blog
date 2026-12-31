import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/env.public", () => ({ publicEnv: { NEXT_PUBLIC_RECAPTCHA_SITE_KEY: "real-site-key", NODE_ENV: "test" } }));

import { ContactForm } from "@/components/contact/contact-form";

const types = [{ id: "t1", slug: "project", name: "接案合作", hint: null, fieldGroup: "PROJECT" as const }];

describe("合作聯絡表單的人機驗證狀態", () => {
  afterEach(() => {
    delete window.grecaptcha;
    document.querySelectorAll("script").forEach((script) => script.remove());
  });

  it("載入失敗時朗讀，並說明可改用下方聯絡方式", async () => {
    render(<ContactForm types={types} services={[]} />);
    const script = await waitFor(() => {
      const found = document.querySelector('script[src*="recaptcha"]');
      expect(found).not.toBeNull();
      return found!;
    });

    act(() => { script.dispatchEvent(new Event("error")); });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("驗證元件載入失敗");
    expect(alert).toHaveTextContent("改用下方的其他聯絡方式");
    expect(screen.getByRole("button", { name: "重新載入驗證" })).toHaveFocus();
  });

  it("驗證過期時清除 token，提供重新驗證並移動焦點", async () => {
    let expire = () => {};
    const reset = vi.fn();
    window.grecaptcha = {
      render: (_container, params) => {
        params.callback("token");
        expire = params["expired-callback"];
        return 1;
      },
      reset,
    };
    render(<ContactForm types={types} services={[]} />);

    act(() => expire());

    const again = screen.getByRole("button", { name: "驗證已過期，請重新驗證" });
    expect(again).toHaveFocus();
    act(() => again.click());
    expect(reset).toHaveBeenCalledWith(1);
    expect(screen.queryByRole("button", { name: "驗證已過期，請重新驗證" })).toBeNull();
  });
});
