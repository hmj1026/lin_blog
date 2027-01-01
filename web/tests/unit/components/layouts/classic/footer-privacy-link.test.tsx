import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Footer } from "@/components/layouts/classic/footer";

vi.mock("@/lib/server-queries", () => ({
  postsQueries: { listActiveCategories: vi.fn(async () => []) },
  siteSettingsQueries: { getDefault: vi.fn(async () => null) },
  siteAppearanceQueries: { getHomepage: vi.fn(async () => ({ navItems: [] })) },
}));
vi.mock("@/lib/server/tools-page", () => ({ hasPublishedTools: async () => false }));

vi.mock("@/components/logo", () => ({ Logo: () => <div>Lin Blog</div> }));
vi.mock("@/components/social-links", () => ({ SocialLinks: () => null }));

describe("Footer privacy navigation", () => {
  it("exposes a keyboard-focusable privacy link on the public-site footer", async () => {
    render(await Footer());

    const link = screen.getByRole("link", { name: "隱私權說明" });
    expect(link).toHaveAttribute("href", "/privacy");
    expect(link).not.toHaveAttribute("tabindex", "-1");
  });
});
