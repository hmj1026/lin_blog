import { describe, expect, it } from "vitest";
import {
  renderNewsletterTestEmail,
  buildNewsletterActionUrl,
  renderNewsletterTransactionalEmail,
} from "@/modules/newsletter/application/email-templates";
import { createFakeTransactionalEmailSender } from "@/test/fakes/newsletter-email-sender";

describe("Newsletter transactional Email contract", () => {
  it.each([
    ["confirmation", "/newsletter/confirm#opaque-token"],
    ["management", "/newsletter/manage#opaque-token"],
  ] as const)("builds a fragment-only %s action URL", (purpose, suffix) => {
    expect(buildNewsletterActionUrl({ siteUrl: "https://example.com/base", purpose, token: "opaque-token" })).toBe(
      `https://example.com${suffix}`
    );
  });

  it.each(["confirmation", "management"] as const)("renders %s as zh-TW HTML and plain text", (purpose) => {
    const message = renderNewsletterTransactionalEmail({
      siteName: "Lin Blog",
      purpose,
      to: "reader@example.com",
      actionUrl: `https://example.com/newsletter/${purpose}#opaque-token`,
      privacyEmail: "privacy@example.com",
    });

    expect(message.subject).toMatch(/[\u3400-\u9fff]/u);
    expect(message.html).toContain("lang=\"zh-TW\"");
    expect(message.html).toContain("opaque-token");
    expect(message.text).toContain("opaque-token");
  });

  it("does not render tracking pixels or user-identifying query parameters", () => {
    const message = renderNewsletterTransactionalEmail({
      siteName: "Lin Blog",
      purpose: "confirmation",
      to: "reader@example.com",
      actionUrl: "https://example.com/newsletter/manage#opaque-token",
      privacyEmail: "privacy@example.com",
    });

    expect(`${message.html}\n${message.text}`).not.toMatch(/tracking pixel|utm_|[?&](email|user|id)=/i);
  });

  it("provides a test-only fake that records the complete application message", async () => {
    const fake = createFakeTransactionalEmailSender();
    const message = renderNewsletterTransactionalEmail({
      siteName: "Lin Blog",
      purpose: "confirmation",
      to: "reader@example.com",
      actionUrl: "https://example.com/newsletter/confirm#opaque-token",
      privacyEmail: "privacy@example.com",
    });

    expect(await fake.sender.send(message, { idempotencyKey: "newsletter/test-id" })).toEqual({ status: "sent" });
    expect(fake.messages).toEqual([message]);
  });
});

it("站名不能插入標頭或 HTML 標記", () => {
  const siteName = ' <script>"&\r\nBcc: x@example.test\u2028\u2029 ';
  const to = "reader@example.test";
  for (const message of [
    renderNewsletterTransactionalEmail({ siteName, to, purpose: "confirmation", actionUrl: "https://example.test", privacyEmail: to }),
    renderNewsletterTestEmail(to, siteName),
  ]) {
    expect(message.subject).not.toMatch(/[\p{Cc}\p{Zl}\p{Zp}]/u);
    expect(message.text).toContain('<script>"&  Bcc: x@example.test');
    expect(message.html).not.toContain("<script>");
    expect(message.html).toContain("&lt;script&gt;&quot;&amp;");
  }
});
