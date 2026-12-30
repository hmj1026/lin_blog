import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { signOut } from "next-auth/react";
import { isStaffBrowser, markStaffBrowser } from "@/lib/tracking-marker";
import { LogoutClient } from "@/app/(frontend)/logout/logout-client";

vi.mock("next-auth/react", () => ({ signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
vi.mock("@/components/logo", () => ({ Logo: () => null }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("登出時關閉預覽並保留原本的跳轉位置", async () => {
  const request = vi.fn().mockResolvedValue({ type: "opaqueredirect" });
  vi.stubGlobal("fetch", request);
  markStaffBrowser();
  render(<LogoutClient callbackUrl="/login" />);
  fireEvent.click(screen.getByRole("button", { name: "登出" }));
  await waitFor(() => expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/login" }));
  expect(isStaffBrowser()).toBe(false);
  expect(request).toHaveBeenCalledWith("/api/preview/disable", expect.objectContaining({ redirect: "manual" }));
});

it("關閉預覽失敗時仍會登出", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  render(<LogoutClient callbackUrl="/" />);
  fireEvent.click(screen.getByRole("button", { name: "登出" }));
  await waitFor(() => expect(signOut).toHaveBeenCalledWith({ callbackUrl: "/" }));
});
