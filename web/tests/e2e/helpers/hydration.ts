import { expect, type Locator } from "@playwright/test";

/**
 * 等到 React 接手該元素。串流的 HTML 早於 script 出現：看得到、甚至可以 focus，
 * 按鍵或點擊仍可能沒有人處理。停用閘門只有部分控制項有，因此另外確認元素已掛上 React 的屬性。
 */
export async function waitForHydrated(target: Locator) {
  await expect(target).toBeEnabled();
  await expect
    .poll(() => target.evaluate((element) => Object.keys(element).some((key) => key.startsWith("__reactProps$"))))
    .toBe(true);
}

/** 等元素可操作後才移動焦點；之後可直接用 `page.keyboard`。 */
export async function focusWhenHydrated(target: Locator) {
  await waitForHydrated(target);
  await target.focus();
}

/** 等元素可操作後，把焦點移到它上面並按鍵。 */
export async function pressWhenHydrated(target: Locator, key: string) {
  await waitForHydrated(target);
  await target.press(key);
}
