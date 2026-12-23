import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import {
  CONFIRMATION_CREDENTIAL_TTL_MS,
  CREDENTIAL_DELIVERY_COOLDOWN_MS,
  MANAGEMENT_CREDENTIAL_TTL_MS,
  createNewsletterCredentialService,
} from "@/modules/newsletter/infrastructure/credentials/newsletter-credential";

const NOW = new Date("2026-09-05T00:00:00.000Z");
const SECRET = "test-secret-with-at-least-32-characters";

function service(nonces: readonly Buffer[] = [Buffer.alloc(32, 7)]) {
  let index = 0;
  return createNewsletterCredentialService({
    secret: SECRET,
    now: () => NOW,
    randomBytes: (size) => {
      const nonce = nonces[index++] ?? nonces.at(-1);
      if (!nonce || nonce.length !== size) throw new Error("invalid test nonce");
      return nonce;
    },
  });
}

describe("newsletter credentials", () => {
  it("fails fast when signing is attempted without a token secret", () => {
    const credentialService = createNewsletterCredentialService({
      secret: "",
      now: () => NOW,
      randomBytes: () => Buffer.alloc(32, 7),
    });

    expect(() => credentialService.issue({ purpose: "confirmation", subscriptionId: "subscription-1" })).toThrow(
      /secret/i
    );
  });

  it("issues a 32-byte base64url opaque confirmation token", () => {
    const issued = service().issue({ purpose: "confirmation", subscriptionId: "subscription-1" });

    expect(Buffer.from(issued.token, "base64url")).toHaveLength(32);
    expect(issued.token).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("derives different tokens for confirmation and management purposes", () => {
    const confirmation = service().issue({ purpose: "confirmation", subscriptionId: "subscription-1" });
    const management = service().issue({ purpose: "management", subscriptionId: "subscription-1" });

    expect(confirmation.token).not.toBe(management.token);
  });

  it("keeps only a SHA-256 hash and non-secret reconstruction metadata", () => {
    const issued = service().issue({ purpose: "confirmation", subscriptionId: "subscription-1" });

    expect(issued.credential).not.toHaveProperty("token");
    expect(issued.credential.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("expires confirmation credentials after 24 hours", () => {
    const issued = service().issue({ purpose: "confirmation", subscriptionId: "subscription-1" });

    expect(issued.credential.expiresAt.getTime() - NOW.getTime()).toBe(CONFIRMATION_CREDENTIAL_TTL_MS);
  });

  it("expires management credentials after 30 minutes", () => {
    const issued = service().issue({ purpose: "management", subscriptionId: "subscription-1" });

    expect(issued.credential.expiresAt.getTime() - NOW.getTime()).toBe(MANAGEMENT_CREDENTIAL_TTL_MS);
  });

  it("reconstructs the same unexpired token from stored metadata", () => {
    const credentialService = service();
    const issued = credentialService.issue({ purpose: "confirmation", subscriptionId: "subscription-1" });

    expect(
      credentialService.reconstruct({
        purpose: "confirmation",
        subscriptionId: "subscription-1",
        credential: issued.credential,
      })
    ).toBe(issued.token);
  });

  it("suppresses another delivery request during the 10-minute cooldown", () => {
    const credentialService = service();
    const issued = credentialService.issue({ purpose: "confirmation", subscriptionId: "subscription-1" });

    expect(
      credentialService.prepareDelivery({
        purpose: "confirmation",
        subscriptionId: "subscription-1",
        existing: { ...issued.credential, deliveryRequestedAt: new Date(NOW.getTime() - CREDENTIAL_DELIVERY_COOLDOWN_MS + 1) },
      })
    ).toEqual({ action: "suppressed" });
  });

  it("reuses an unexpired token after the cooldown without extending expiry", () => {
    const credentialService = service();
    const issued = credentialService.issue({ purpose: "confirmation", subscriptionId: "subscription-1" });
    const result = credentialService.prepareDelivery({
      purpose: "confirmation",
      subscriptionId: "subscription-1",
      existing: { ...issued.credential, deliveryRequestedAt: new Date(NOW.getTime() - CREDENTIAL_DELIVERY_COOLDOWN_MS) },
    });

    expect(result.action).toBe("reused");
    expect(result.action !== "suppressed" && result.token).toBe(issued.token);
    expect(result.action !== "suppressed" && result.credential.expiresAt).toEqual(issued.credential.expiresAt);
  });

  it("rotates an expired credential after cooldown", () => {
    const credentialService = service([Buffer.alloc(32, 7), Buffer.alloc(32, 8)]);
    const issued = credentialService.issue({ purpose: "confirmation", subscriptionId: "subscription-1" });
    const result = credentialService.prepareDelivery({
      purpose: "confirmation",
      subscriptionId: "subscription-1",
      existing: {
        ...issued.credential,
        expiresAt: new Date(NOW.getTime() - 1),
        deliveryRequestedAt: new Date(NOW.getTime() - CREDENTIAL_DELIVERY_COOLDOWN_MS),
      },
    });

    expect(result.action).toBe("rotated");
    expect(result.action !== "suppressed" && result.token).not.toBe(issued.token);
    expect(result.action !== "suppressed" && result.credential.nonce).not.toBe(issued.credential.nonce);
  });
  it.each(["confirmation", "management"] as const)("rotates an unexpired %s credential after a signing secret change", (purpose) => {
    const issued = service().issue({ purpose, subscriptionId: "subscription-1" });
    const current = createNewsletterCredentialService({
      secret: "replacement-secret-with-at-least-32-characters",
      now: () => new Date(NOW.getTime() + CREDENTIAL_DELIVERY_COOLDOWN_MS),
    });
    const result = current.prepareDelivery({ purpose, subscriptionId: "subscription-1", existing: issued.credential });

    expect(result.action).toBe("rotated");
    if (result.action === "suppressed") throw new Error("Expected an eligible delivery");
    expect(current.hashToken(result.token)).toBe(result.credential.tokenHash);
    expect(result.credential.tokenHash).not.toBe(issued.credential.tokenHash);
  });

});
