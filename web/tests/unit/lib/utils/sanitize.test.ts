import { describe, expect, it } from "vitest";
import { sanitizePostHtml, sanitizeRawPostHtml, stripDangerousCss } from "@/lib/utils/sanitize";

describe("sanitizePostHtml", () => {
  it("keeps basic formatting and images", () => {
    const html = `<h2>Title</h2><p><strong>bold</strong> <em>italic</em></p><img src="/uploads/a.png" alt="a">`;
    const out = sanitizePostHtml(html);
    expect(out).toContain("<h2>");
    expect(out).toContain("<strong>");
    expect(out).toContain("<img");
    expect(out).toContain('src="/uploads/a.png"');
  });
});

describe("sanitizeRawPostHtml", () => {
  it("strips javascript: url() from style attributes", () => {
    const html = `<div style="background:url(javascript:alert(1))">x</div>`;
    const out = sanitizeRawPostHtml(html);
    expect(out).not.toMatch(/javascript:/i);
  });
});

describe("stripDangerousCss", () => {
  it("removes @import and expression", () => {
    expect(stripDangerousCss("@import url(x.css); a{color:red}")).not.toMatch(/@import/i);
    expect(stripDangerousCss("a{width:expression(1)}")).not.toMatch(/expression\s*\(/i);
  });

  it("preserves scroll-behavior while removing standalone behavior/-ms-behavior", () => {
    const out = stripDangerousCss("scroll-behavior:smooth;behavior:url(x.htc);-ms-behavior:url(y)");
    expect(out).toContain("scroll-behavior:smooth");
    expect(out).not.toMatch(/[;{\s^]behavior\s*:\s*url\(x\.htc\)/i);
    expect(out).not.toMatch(/-ms-behavior/i);
  });

  it("strips behavior immediately after a rule-closing brace", () => {
    // `}` must count as a property-name boundary, else a dangling
    // `behavior:` after a closed rule slips through (codex review).
    const out = stripDangerousCss("a{color:red}behavior:url(x.htc)");
    expect(out).toContain("a{color:red}");
    expect(out).not.toMatch(/behavior\s*:\s*url/i);
  });
});

