import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { describe, it, expect, vi } from "vitest";
import {
  buildRawPostSrcDoc,
  RAW_HTML_FRAME_HEIGHT_MESSAGE,
  RAW_HTML_FRAME_HEIGHT_REQUEST_MESSAGE,
} from "@/lib/frontend/raw-srcdoc";

describe("buildRawPostSrcDoc", () => {
  it("handles the height request message so a late-hydrating parent can pull the height", () => {
    // 回歸鎖定：iframe 於載入時 push 的高度訊息可能早於 parent listener 附掛
    // 而丟失，srcdoc script 必須回應 parent 就緒後補發的高度請求（握手）。
    const srcDoc = buildRawPostSrcDoc("<p>content</p>");
    const script = srcDoc.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
    const listeners: Record<string, (event: unknown) => void> = {};
    const postMessage = vi.fn();

    runInNewContext(script, {
      document: {
        documentElement: { scrollHeight: 420 },
        body: { scrollHeight: 0 },
        addEventListener: () => {},
      },
      window: {
        addEventListener: (event: string, cb: (event: unknown) => void) => {
          listeners[event] = cb;
        },
      },
      parent: { postMessage },
    });

    postMessage.mockClear();
    listeners.message({ data: { type: RAW_HTML_FRAME_HEIGHT_REQUEST_MESSAGE } });
    expect(postMessage).toHaveBeenCalledWith({ type: RAW_HTML_FRAME_HEIGHT_MESSAGE, height: 420 }, "*");
  });

  it("resets html and body margin/padding to zero with no left-right body padding", () => {
    const srcDoc = buildRawPostSrcDoc("<p>content</p>");

    expect(srcDoc).toMatch(/html,\s*body\s*\{\s*margin:\s*0;\s*padding:\s*0;\s*\}/);
    expect(srcDoc).not.toMatch(/padding:\s*1rem\s*1\.5rem/);

    const styleBlock = srcDoc.match(/<style>([\s\S]*?)<\/style>/)?.[1] ?? "";
    const paddingDeclarations = styleBlock.match(/padding:\s*[^;]+;/g) ?? [];
    for (const declaration of paddingDeclarations) {
      expect(declaration).toMatch(/padding:\s*0;/);
    }
  });

  it("does not set a content max-width in the system CSS", () => {
    const srcDoc = buildRawPostSrcDoc("<p>content</p>");

    expect(srcDoc).not.toMatch(/body\s*\{[^}]*max-width/);

    const maxWidthMatches = srcDoc.match(/[a-z]+\s*\{[^}]*max-width[^}]*\}/g) ?? [];
    expect(maxWidthMatches).toHaveLength(1);
    expect(maxWidthMatches[0]).toMatch(/^img/);
    expect(srcDoc).toContain("img { max-width: 100%");
  });

  it("CSP 位於使用者內容之前，只允許與雜湊相符的系統指令碼", () => {
    const srcDoc = buildRawPostSrcDoc("<p>content</p>");
    const [, policy] = srcDoc.match(/<head>\n<meta http-equiv="Content-Security-Policy" content="([^"]+)"/) ?? [];
    const script = srcDoc.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? "";
    const hash = createHash("sha256").update(script).digest("base64");

    expect(policy).toBe(`script-src 'sha256-${hash}'; object-src 'none'; base-uri 'none'`);
  });

  it("系統指令碼不隨內容改變", () => {
    const scriptOf = (html: string) => buildRawPostSrcDoc(html).split("\n<script>")[1];
    expect(scriptOf("<p>甲</p>")).toBe(scriptOf("<h2>乙</h2>"));
  });

  it("embeds the raw html body content verbatim", () => {
    const authorHtml =
      '<h2>Title</h2><p>Body text</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">grid content</div>';
    const srcDoc = buildRawPostSrcDoc(authorHtml);

    expect(srcDoc).toContain(authorHtml);
  });
});
