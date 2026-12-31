import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ContentImage } from "@/components/content-image";

const SRCSET = "/api/files/a?w=480 480w, /api/files/a?w=960 960w, /api/files/a?w=1600 1600w";

describe("前台圖片", () => {
  it("上傳的圖片提供三種寬度，預設延後載入", () => {
    render(<ContentImage src="/api/files/a" alt="封面" sizes="50vw" fill className="object-contain" />);

    const image = screen.getByRole("img", { name: "封面" });
    expect(image).toHaveAttribute("src", "/api/files/a");
    expect(image).toHaveAttribute("srcset", SRCSET);
    expect(image).toHaveAttribute("sizes", "50vw");
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image).toHaveClass("object-contain", "absolute", "inset-0");
  });

  it("首屏圖片優先載入，並預先告知瀏覽器可選的尺寸", () => {
    const html = renderToString(<ContentImage src="/api/files/a" alt="封面" sizes="50vw" width={900} height={520} priority />);

    expect(html).toMatch(/<link rel="preload" as="image"[^>]*imageSrcSet="[^"]*w=480 480w/i);
    expect(html).toMatch(/<img[^>]*fetchPriority="high"/i);
    expect(html).not.toContain('loading="lazy"');
  });

  it("其他圖片沿用原本的處理", () => {
    render(<ContentImage src="/images/a.png" alt="封面" sizes="50vw" fill />);
    expect(screen.getByRole("img").getAttribute("srcset")).toContain("/_next/image");
  });

  it("接手前就載入完成的圖片仍會通知", () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    const natural = vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(500);
    const onLoad = vi.fn();
    render(<ContentImage src="/api/files/a" alt="封面" sizes="50vw" fill onLoad={onLoad} />);

    expect(onLoad).toHaveBeenCalledWith(screen.getByRole("img"));
    complete.mockRestore();
    natural.mockRestore();
  });
});
