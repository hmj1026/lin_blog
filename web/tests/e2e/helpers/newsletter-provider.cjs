/** Playwright 專用受控 provider；只透過測試 webServer 的 NODE_OPTIONS 載入。 */
if (process.env.NODE_ENV === "production") throw new Error("Newsletter E2E provider cannot run in production");
const originalFetch = globalThis.fetch;
globalThis.fetch = async function newsletterControlledFetch(input, init) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url === "https://api.resend.com/emails") {
    return new Response(JSON.stringify({ id: "newsletter-e2e-controlled" }), { status: 200 });
  }
  return originalFetch(input, init);
};
