import { describe, expect, it } from "vitest";
import { createNewsletterUseCases } from "@/modules/newsletter/application/use-cases";
import type { NewsletterSubscriptionRecord, NewsletterSubscriptionWriteRepository } from "@/modules/newsletter/application/ports";
import { newsletterPlacementLabel, type NewsletterPlacement } from "@/modules/newsletter/client";
import { createFakeNewsletterCredentialService } from "@/test/fakes/newsletter-credential-service";

const NOW = new Date("2026-12-25T12:00:00.000Z");
const REQUEST = { email: "reader@example.com", captchaToken: "ok", sourceKey: "source" };

/** 只保存一筆訂閱的記憶體 repository。 */
function setup() {
  let current: NewsletterSubscriptionRecord | null = null;
  const writeRepo = {
    async transactByEmail({ mutate }) {
      const mutation = mutate(current);
      current = mutation.record;
      return mutation.result;
    },
  } as Partial<NewsletterSubscriptionWriteRepository> as NewsletterSubscriptionWriteRepository;
  const useCases = createNewsletterUseCases({
    writeRepo,
    credentialService: createFakeNewsletterCredentialService(() => NOW),
    captchaVerifier: { verify: async () => ({ ok: true }) },
    rateLimiter: { check: async () => ({ allowed: true }) },
    getAcquisitionConfig: async () => ({ delivery: null }),
    now: () => NOW,
    createId: () => "id",
  });
  return {
    subscribe: (placement?: NewsletterPlacement) => useCases.subscribe({ ...REQUEST, ...(placement ? { placement } : {}) }),
    get current() { return current!; },
    set(next: Partial<NewsletterSubscriptionRecord>) { current = { ...current!, ...next }; },
  };
}

describe("訂閱位置", () => {
  it.each(["FOOTER", "ARTICLE", "HOME"] as const)("新申請記下表單位置 %s", async (placement) => {
    const stack = setup();
    expect(await stack.subscribe(placement)).toEqual({ status: "accepted" });
    expect(stack.current.placement).toBe(placement);
  });

  it("保存期內重複提交不覆寫原本的位置", async () => {
    const stack = setup();
    await stack.subscribe("FOOTER");
    await stack.subscribe("ARTICLE");
    expect(stack.current.placement).toBe("FOOTER");
  });

  it("取消後重新申請使用這一次的位置，沒有提供時不沿用舊值", async () => {
    const stack = setup();
    await stack.subscribe("FOOTER");
    stack.set({ status: "UNSUBSCRIBED" });
    await stack.subscribe();
    expect(stack.current.placement ?? null).toBeNull();
  });

  it.each([
    ["FOOTER", "頁尾"], ["ARTICLE", "文章頁"], ["HOME", "首頁區塊"],
    [null, "未記錄"], [undefined, "未記錄"], ["https://example.test/from", "未記錄"],
  ])("位置 %s 顯示為「%s」", (value, label) => {
    expect(newsletterPlacementLabel(value)).toBe(label);
  });
});
