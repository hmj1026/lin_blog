import { readFileSync } from "node:fs";
import colors from "tailwindcss/colors";
import { describe, it, expect, vi } from "vitest";
import React from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Button } from "@/components/ui/button";

describe("Button", () => {
  it("renders with default props", () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole("button", { name: "Click me" });
    expect(button).toBeInTheDocument();
  });

  it("handles click events", async () => {
    const handleClick = vi.fn();
    render(<Button onClick={handleClick}>Click me</Button>);
    
    const button = screen.getByRole("button", { name: "Click me" });
    await userEvent.click(button);
    
    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it("非同步操作完成前連點只送出一次，且保留鍵盤焦點", async () => {
    let finish = () => {};
    const save = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<Button onClick={save}>儲存</Button>);
    const button = screen.getByRole("button", { name: "儲存" });

    button.focus();
    // 同一輪事件內連點：第二次點擊時按鈕尚未重新渲染
    act(() => { button.click(); button.click(); });
    expect(save).toHaveBeenCalledTimes(1);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();

    await act(async () => finish());
    expect(button).not.toHaveAttribute("aria-disabled");
    await userEvent.click(button);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("同步操作不停用按鈕", async () => {
    const toggle = vi.fn();
    render(<Button onClick={toggle}>切換</Button>);
    const button = screen.getByRole("button", { name: "切換" });
    await userEvent.click(button);
    await userEvent.click(button);
    expect(toggle).toHaveBeenCalledTimes(2);
  });

  it("applies primary variant by default", () => {
    render(<Button>Primary</Button>);
    const button = screen.getByRole("button");
    expect(button).toHaveClass("bg-brand");
    expect(button).toHaveClass("text-white");
  });

  it("applies secondary variant styles", () => {
    render(<Button variant="secondary">Secondary</Button>);
    const button = screen.getByRole("button");
    expect(button).toHaveClass("bg-white");
    expect(button).toHaveClass("border-base-300");
  });

  it("applies ghost variant styles", () => {
    render(<Button variant="ghost">Ghost</Button>);
    const button = screen.getByRole("button");
    expect(button).toHaveClass("hover:bg-base-200");
  });

  // New Variants Tests
  describe("Danger Variant", () => {
    it("白底紅字", () => {
      render(<Button variant="danger">刪除</Button>);
      const button = screen.getByRole("button", { name: "刪除" });
      expect(button).toBeInTheDocument();
      expect(button).toHaveClass("bg-white");
      expect(button).toHaveClass("text-red-700");
    });

    it("懸停時顯示淡紅底", () => {
      render(<Button variant="danger">刪除</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("hover:bg-red-50");
    });

    it("has red border", () => {
      render(<Button variant="danger">刪除</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("border-red-600");
    });
  });

  describe("Outline Variant", () => {
    it("白底紫框", () => {
      render(<Button variant="outline">取消</Button>);
      const button = screen.getByRole("button", { name: "取消" });
      expect(button).toBeInTheDocument();
      expect(button).toHaveClass("bg-white");
      expect(button).toHaveClass("border-purple");
    });

    it("懸停時使用淡紫底", () => {
      render(<Button variant="outline">取消</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("hover:bg-purple/10");
    });
  });

  describe("Link Variant", () => {
    it("renders as text link without background", () => {
      render(<Button variant="link">了解更多</Button>);
      const button = screen.getByRole("button", { name: "了解更多" });
      expect(button).toBeInTheDocument();
      expect(button).toHaveClass("text-purple");
      expect(button).toHaveClass("underline");
    });

    it("has underline decoration", () => {
      render(<Button variant="link">連結</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("underline-offset-4");
    });
  });

  // Glassmorphism Effect Tests
  describe("按鈕外觀", () => {
    it("主要按鈕不縮小", () => {
      render(<Button variant="primary">Primary</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("shrink-0");
    });

    it("主要按鈕使用品牌色", () => {
      render(<Button variant="primary">Primary</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("bg-brand");
    });

    it("次要按鈕文字不折行", () => {
      render(<Button variant="secondary">Secondary</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("whitespace-nowrap");
    });
  });

  // Interactive States Tests
  describe("Interactive States", () => {
    it("懸停時改變底色", () => {
      render(<Button variant="primary">Hover Test</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("hover:bg-brand/90");
    });

    it("僅套用顏色過渡", () => {
      render(<Button variant="primary">Active Test</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("transition-colors");
    });

    it("焦點使用外框", () => {
      render(<Button>Focus Test</Button>);
      const button = screen.getByRole("button");
      expect(button).toHaveClass("focus-visible:outline-2");
      expect(button).toHaveClass("focus-visible:outline-purple");
    });
  });

  it("disables the button when disabled prop is true", () => {
    render(<Button disabled>Disabled</Button>);
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    expect(button).toHaveClass("disabled:opacity-60");
  });

  it("applies custom class names", () => {
    render(<Button className="custom-class">Custom</Button>);
    const button = screen.getByRole("button");
    expect(button).toHaveClass("custom-class");
  });
});

it("後台各款按鈕文字對比至少 4.5，實色邊界與外側白底至少 3", () => {
  const css = readFileSync("src/app/globals.css", "utf8").split(".admin-layout * {")[1].split("}")[0];
  const palette: Record<string, string> = {
    white: "#ffffff", "red-600": colors.red[600], "red-700": colors.red[700],
    ...Object.fromEntries([...css.matchAll(/--color-([\w-]+): (#[\da-f]+)/gi)].map(([, key, value]) => [key, value])),
  };
  palette.brand = palette["brand-bg"];
  palette["base-300"] = palette["neutral-500"];
  function luminance(key: string) {
    const [r, g, b] = palette[key].slice(1).match(/../g)!.map(hex => {
      const c = parseInt(hex, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a: string, b: string) {
    const values = [luminance(a), luminance(b)];
    return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
  }
  for (const variant of ["primary", "secondary", "outline", "ghost", "danger", "link"] as const) {
    const { unmount } = render(<Button variant={variant}>{variant}</Button>);
    const button = screen.getByRole("button");
    const color = (prefix: string) => Object.keys(palette).find(key => button.classList.contains(prefix + key));
    expect(contrast(color("text-")!, color("bg-") ?? "white")).toBeGreaterThanOrEqual(4.5);
    if (variant !== "ghost" && variant !== "link") {
      expect(contrast(color("border-")!, "white")).toBeGreaterThanOrEqual(3);
    }
    unmount();
  }
});
