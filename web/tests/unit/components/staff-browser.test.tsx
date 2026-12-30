import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { StaffBrowserMarker } from "@/components/admin/staff-browser-marker";
import { clearStaffBrowser, isStaffBrowser } from "@/lib/tracking-marker";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it("進入後台後標記這個瀏覽器，登出後清除", () => {
  expect(isStaffBrowser()).toBe(false);
  render(<StaffBrowserMarker />);
  expect(isStaffBrowser()).toBe(true);
  clearStaffBrowser();
  expect(isStaffBrowser()).toBe(false);
});

it("瀏覽器停用儲存空間時視為一般訪客，不拋出錯誤", () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
  expect(isStaffBrowser()).toBe(false);
});
