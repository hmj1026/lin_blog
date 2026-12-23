import "./setup";
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => {
  cleanup();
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
