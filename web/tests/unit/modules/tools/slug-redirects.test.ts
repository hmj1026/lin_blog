import { describe, expect, it } from "vitest";
import { buildToolSlugRedirects } from "@/modules/tools/domain/slug-redirects";

describe("工具舊代稱", () => {
  it("將舊代稱導向已公開工具", () => {
    const redirects = buildToolSlugRedirects([{ slug: "old", tool: { slug: "new" } }]);
    expect(redirects.get("old")).toBe("/tools/new");
  });
});
