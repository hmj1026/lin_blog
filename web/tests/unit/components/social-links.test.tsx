import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SocialLinks } from "@/components/social-links";

const DISABLED = {
  showFacebook: false, facebookUrl: null,
  showInstagram: false, instagramUrl: null,
  showThreads: false, threadsUrl: null,
  showLine: false, lineUrl: null,
};
const FACEBOOK = { showFacebook: true, facebookUrl: "https://facebook.com/test" };
const INSTAGRAM = { showInstagram: true, instagramUrl: "https://instagram.com/test" };
const THREADS = { showThreads: true, threadsUrl: "https://threads.net/@test" };
const LINE = { showLine: true, lineUrl: "https://line.me/ti/p/@test" };

/** 依畫面順序列出顯示的平台與連結。 */
const links = () => screen.queryAllByRole("link").map((link) => [link.dataset.testid, link.getAttribute("href")]);

describe("SocialLinks", () => {
  it.each([
    ["沒有設定", null],
    ["全部停用", DISABLED],
    ["啟用但沒有網址", { ...DISABLED, showFacebook: true, showInstagram: true, instagramUrl: "" }],
  ])("%s時不顯示", (_name, settings) => {
    const { container } = render(<SocialLinks settings={settings} />);
    expect(container.firstChild).toBeNull();
  });

  it.each([
    ["Facebook", FACEBOOK, ["facebook"]],
    ["Instagram", INSTAGRAM, ["instagram"]],
    ["Threads", THREADS, ["threads"]],
    ["LINE", LINE, ["line"]],
    ["停用但留有網址的平台除外", { ...INSTAGRAM, facebookUrl: FACEBOOK.facebookUrl }, ["instagram"]],
    ["部分平台", { ...FACEBOOK, ...THREADS }, ["facebook", "threads"]],
    ["全部平台", { ...FACEBOOK, ...INSTAGRAM, ...THREADS, ...LINE }, ["facebook", "instagram", "threads", "line"]],
  ])("只顯示啟用的平台：%s", (_name, enabled, platforms) => {
    const urls: Record<string, string> = {
      facebook: FACEBOOK.facebookUrl, instagram: INSTAGRAM.instagramUrl, threads: THREADS.threadsUrl, line: LINE.lineUrl,
    };
    render(<SocialLinks settings={{ ...DISABLED, ...enabled }} />);
    expect(links()).toEqual(platforms.map((name) => [`social-link-${name}`, urls[name]]));
  });

  it("在新分頁開啟，且不讓對方存取原頁面", () => {
    render(<SocialLinks settings={{ ...DISABLED, ...FACEBOOK }} />);
    expect(screen.getByRole("link")).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link")).toHaveAttribute("rel", "noopener noreferrer");
  });
});
