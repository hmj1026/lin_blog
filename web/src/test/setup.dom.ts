import "./setup";
import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
});

// 元件測試沒有掛載 App Router；需要驗證導覽的測試檔自行覆寫。
vi.mock("next/navigation", async (importOriginal) => {
  const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() };
  return { ...(await importOriginal<typeof import("next/navigation")>()), useRouter: () => router };
});

// jsdom 尚未提供原生模態行為，僅模擬測試需要的開關、焦點與取消事件。
const dialogs: HTMLDialogElement[] = [];
const triggers = new WeakMap<HTMLDialogElement, HTMLElement>();
const prototype = HTMLDialogElement.prototype;
if (!prototype.showModal) {
  prototype.showModal = function () {
    if (this.open) return;
    if (document.activeElement instanceof HTMLElement) triggers.set(this, document.activeElement);
    this.open = true;
    dialogs.push(this);
    const first = this.querySelector<HTMLElement>("button:not(:disabled)");
    if (!first) this.tabIndex = -1;
    (first ?? this).focus();
  };
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const modal = dialogs.at(-1);
    if (modal?.dispatchEvent(new Event("cancel", { cancelable: true }))) modal.close();
  });
}
if (!prototype.close) {
  prototype.close = function () {
    if (!this.open) return;
    this.open = false;
    const index = dialogs.indexOf(this);
    if (index >= 0) dialogs.splice(index, 1);
    triggers.get(this)?.focus();
    this.dispatchEvent(new Event("close"));
  };
}
