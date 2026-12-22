import { test, expect } from "@playwright/test";
import { waitForNoPendingRequests } from "./helpers/network";
import { gotoSettled } from "./helpers/streaming";

test.describe("Analytics scripts", () => {
  test("injects GA, GTM, and FB Pixel when ids are set", async ({ page }) => {
    await page.route("https://www.googletagmanager.com/**", (route) => route.abort());
    await page.route("https://connect.facebook.net/**", (route) => route.abort());

    await gotoSettled(page, "/");
    await expect(page.locator("script#_next-ga")).toHaveAttribute(
      "src",
      /gtag\/js\?id=G-TEST123/
    );
    await expect(page.locator("script#_next-gtm")).toHaveAttribute(
      "src",
      /gtm\.js\?id=GTM-TEST123/
    );
    await expect(page.locator("script#fb-pixel")).toHaveCount(1);
  });

  for (const path of ["/newsletter/confirm", "/newsletter/manage"]) {
    test(`loads no third-party tracking on ${path}`, async ({ page }) => {
      const trackingRequests: string[] = [];
      page.on("request", (request) => {
        if (/googletagmanager\.com|google-analytics\.com|facebook\.(?:net|com)/.test(request.url())) trackingRequests.push(new URL(request.url()).host);
      });
      await gotoSettled(page, path);
      await expect(page.getByRole("alert").filter({ hasText: "連結無效" })).toBeVisible();
      await waitForNoPendingRequests(page);
      expect(trackingRequests).toEqual([]);
      await expect(page.locator("script#fb-pixel, script#_next-ga, script#_next-gtm")).toHaveCount(0);
    });
  }
});
