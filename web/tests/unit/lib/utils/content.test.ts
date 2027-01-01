import { describe, expect, it, vi } from "vitest";

vi.mock("@/env.public", () => ({
  publicEnv: { NEXT_PUBLIC_UPLOAD_BASE_URL: "https://cdn.example.com" },
}));

import { resolveUploadUrl } from "@/lib/utils/content";

describe("resolveUploadUrl", () => {
  it("keeps absolute urls", () => {
    expect(resolveUploadUrl("https://example.com/a.png")).toBe("https://example.com/a.png");
    expect(resolveUploadUrl("data:image/png;base64,xxx")).toBe("data:image/png;base64,xxx");
  });

  it("prefixes base url for relative paths", () => {
    expect(resolveUploadUrl("uploads/a.png")).toBe("https://cdn.example.com/uploads/a.png");
    expect(resolveUploadUrl("/uploads/a.png")).toBe("https://cdn.example.com/uploads/a.png");
  });
});

