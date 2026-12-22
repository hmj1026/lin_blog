import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";
import { revalidatePublicContent } from "@/lib/server/public-cache";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));

describe("revalidatePublicContent", () => {
  beforeEach(() => vi.resetAllMocks());

  it("讓整站公開頁一起失效", () => {
    revalidatePublicContent("post.created");

    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("失效本身失敗時不外拋，並記錄原因", () => {
    vi.mocked(revalidatePath).mockImplementation(() => {
      throw new Error("static generation store missing");
    });

    expect(() => revalidatePublicContent("post.created")).not.toThrow();
    expect(logger.error).toHaveBeenCalledWith("public_cache.revalidate_failed", {
      code: "Error",
      reason: "post.created",
    });
  });
});
