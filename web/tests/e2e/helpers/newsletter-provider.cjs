/** Playwright 專用受控 provider；只透過測試 webServer 的 NODE_OPTIONS 載入。 */
if (process.env.NODE_ENV === "production") throw new Error("Newsletter E2E provider cannot run in production");
const originalFetch = globalThis.fetch;
const { appendFileSync, mkdirSync } = require("node:fs");
const path = require("node:path");
globalThis.fetch = async function newsletterControlledFetch(input, init) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url === "https://api.resend.com/emails") {
    const capture = process.env.NEWSLETTER_E2E_CAPTURE_FILE;
    if (capture) {
      mkdirSync(path.dirname(capture), { recursive: true });
      appendFileSync(capture, `${JSON.stringify(JSON.parse(init.body))}\n`);
    }
    return new Response(JSON.stringify({ id: "newsletter-e2e-controlled" }), { status: 200 });
  }
  return originalFetch(input, init);
};
