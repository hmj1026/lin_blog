import type {
  NewsletterCredential,
  NewsletterCredentialPurpose,
  NewsletterCredentialService,
} from "@/modules/newsletter/application/ports";

const TTL_MS: Record<NewsletterCredentialPurpose, number> = {
  confirmation: 24 * 60 * 60 * 1000,
  management: 30 * 60 * 1000,
};

/** 僅供 application 測試注入的決定性憑證服務；實際簽章由 credential adapter 測試驗證。 */
export function createFakeNewsletterCredentialService(now: () => Date): NewsletterCredentialService {
  let sequence = 0;
  const tokenFor = (purpose: NewsletterCredentialPurpose, subscriptionId: string, nonce: string) =>
    `fake-token:${purpose}:${subscriptionId}:${nonce}`;
  const hashToken = (token: string) => `fake-hash:${token}`;

  return {
    hashToken,
    issue({ purpose, subscriptionId }) {
      const issuedAt = now();
      const nonce = `nonce-${++sequence}`;
      const token = tokenFor(purpose, subscriptionId, nonce);
      const credential: NewsletterCredential = {
        nonce,
        tokenHash: hashToken(token),
        issuedAt,
        expiresAt: new Date(issuedAt.getTime() + TTL_MS[purpose]),
        deliveryRequestedAt: issuedAt,
      };
      return { token, credential };
    },
    reconstruct: ({ purpose, subscriptionId, credential }) => tokenFor(purpose, subscriptionId, credential.nonce),
    prepareDelivery() {
      throw new Error("prepareDelivery belongs to the delivery dispatcher, not acquisition or lifecycle actions");
    },
  };
}
