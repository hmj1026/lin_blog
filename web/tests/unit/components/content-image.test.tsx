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

  it("外部 HTTPS 封面可直接顯示，不經圖片最佳化", () => {
    const src = "https://example.org/cover.jpg";
    vi.stubEnv("NODE_ENV", "development");
    try {
      render(<ContentImage src={src} alt="封面" sizes="50vw" fill />);
      expect(screen.getByRole("img")).toHaveAttribute("src", src);
      expect(screen.getByRole("img")).not.toHaveAttribute("srcset");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("站內圖片仍經過圖片最佳化", () => {
    render(<ContentImage src="/images/a.png" alt="封面" sizes="50vw" fill />);
    expect(screen.getByRole("img").getAttribute("src")).toContain("/_next/image");
    expect(screen.getByRole("img").getAttribute("srcset")).toContain("/_next/image");
  });

  it.each(["/api/files/a?v=2", "/api/files/a/b"])("以 /api/files/ 開頭但格式不同的網址照常顯示：%s", (src) => {
    vi.stubEnv("NODE_ENV", "development");
    render(<ContentImage src={src} alt="封面" sizes="50vw" fill />);
    expect(screen.getByRole("img")).toHaveAttribute("src", src);
    vi.unstubAllEnvs();
  });

  it("接手前就載入失敗的圖片會重新載入一次，讓失敗通知送達", () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    const reload = vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (this: HTMLImageElement) {
      this.dispatchEvent(new Event("error"));
    });
    /** 接手伺服器輸出的 HTML；圖片在此之前就已載入失敗。 */
    const hydrate = (onError?: () => void) => {
      const element = <ContentImage src="/api/files/a" alt="封面" sizes="50vw" fill onError={onError} />;
      const container = document.body.appendChild(document.createElement("div"));
      container.innerHTML = renderToString(element);
      render(element, { container, hydrate: true });
    };
    const onError = vi.fn();
    hydrate(onError);
    expect(reload).toHaveBeenCalledExactlyOnceWith("/api/files/a");
    expect(onError).toHaveBeenCalledTimes(1);

    // 沒有人需要失敗通知時不重新載入
    hydrate();
    expect(reload).toHaveBeenCalledTimes(1);
    complete.mockRestore();
    reload.mockRestore();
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
