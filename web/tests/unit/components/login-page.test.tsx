import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { push, signIn } = vi.hoisted(() => ({ push: vi.fn(), signIn: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock("next-auth/react", () => ({ signIn }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams({ from: "//evil.example" }),
}));

import LoginPage from "@/app/login/page";

it("登入後不導向站外的 from", async () => {
  render(<LoginPage />);

  await userEvent.type(screen.getByLabelText("Email"), "admin@example.test");
  await userEvent.type(screen.getByLabelText("密碼"), "password");
  await userEvent.click(screen.getByRole("button", { name: "登入" }));

  expect(signIn).toHaveBeenCalledWith("credentials", expect.objectContaining({ callbackUrl: "/admin" }));
  expect(push).toHaveBeenCalledWith("/admin");
});
