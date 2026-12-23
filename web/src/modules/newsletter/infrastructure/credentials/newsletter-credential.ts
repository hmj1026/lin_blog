import "server-only";

import { Buffer } from "node:buffer";
import { createHash, createHmac, randomBytes as nodeRandomBytes } from "node:crypto";
import { DELIVERY_COOLDOWN_MS } from "../../domain/delivery-policy";
import type {
  NewsletterCredential,
  NewsletterCredentialPurpose,
  NewsletterCredentialService,
  PreparedCredentialDelivery,
} from "../../application/ports";

/** 確認憑證有效 24 小時。 */
export const CONFIRMATION_CREDENTIAL_TTL_MS = 24 * 60 * 60 * 1000;

/** 管理憑證有效 30 分鐘。 */
export const MANAGEMENT_CREDENTIAL_TTL_MS = 30 * 60 * 1000;

/** 同用途交易信至少相隔 10 分鐘。 */
export const CREDENTIAL_DELIVERY_COOLDOWN_MS = DELIVERY_COOLDOWN_MS;

export type {
  NewsletterCredential,
  NewsletterCredentialPurpose,
  PreparedCredentialDelivery,
} from "../../application/ports";

const CREDENTIAL_NONCE_BYTES = 32;

/** 計算可持久化的 SHA-256 token hash；資料庫不得保存 token 明文。 */
export function hashNewsletterCredentialToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function credentialTtl(purpose: NewsletterCredentialPurpose): number {
  return purpose === "confirmation" ? CONFIRMATION_CREDENTIAL_TTL_MS : MANAGEMENT_CREDENTIAL_TTL_MS;
}

function deriveToken(input: {
  secret: string;
  purpose: NewsletterCredentialPurpose;
  subscriptionId: string;
  nonce: string;
  issuedAt: Date;
}): string {
  const payload = [input.purpose, input.subscriptionId, input.nonce, input.issuedAt.toISOString()].join("|");
  return createHmac("sha256", input.secret).update(payload).digest("base64url");
}

/** 建立具固定 clock 與可注入 CSPRNG 的 Newsletter credential service。 */
export function createNewsletterCredentialService(deps: {
  secret: string;
  now: () => Date;
  randomBytes?: (size: number) => Buffer;
}): NewsletterCredentialService {
  const randomBytes = deps.randomBytes ?? nodeRandomBytes;

  /** 只在需要簽署或重建 token 時驗證 secret，純雜湊仍可獨立使用。 */
  function requireSigningSecret(): string {
    const secret = deps.secret.trim();
    if (!secret) throw new Error("Newsletter token secret is not configured");
    return secret;
  }

  function issueAt(input: {
    purpose: NewsletterCredentialPurpose;
    subscriptionId: string;
    now: Date;
  }): { token: string; credential: NewsletterCredential } {
    const nonce = randomBytes(CREDENTIAL_NONCE_BYTES).toString("base64url");
    const token = deriveToken({
      secret: requireSigningSecret(),
      purpose: input.purpose,
      subscriptionId: input.subscriptionId,
      nonce,
      issuedAt: input.now,
    });
    return {
      token,
      credential: Object.freeze({
        nonce,
        tokenHash: hashNewsletterCredentialToken(token),
        issuedAt: input.now,
        expiresAt: new Date(input.now.getTime() + credentialTtl(input.purpose)),
        deliveryRequestedAt: input.now,
      }),
    };
  }

  return {
    hashToken: hashNewsletterCredentialToken,
    /** 簽發新用途憑證。 */
    issue(input: { purpose: NewsletterCredentialPurpose; subscriptionId: string }): {
      token: string;
      credential: NewsletterCredential;
    } {
      return issueAt({ ...input, now: deps.now() });
    },

    /** 從非秘密中繼資料重建同一枚未過期 token。 */
    reconstruct(input: {
      purpose: NewsletterCredentialPurpose;
      subscriptionId: string;
      credential: NewsletterCredential;
    }): string {
      return deriveToken({
        secret: requireSigningSecret(),
        purpose: input.purpose,
        subscriptionId: input.subscriptionId,
        nonce: input.credential.nonce,
        issuedAt: input.credential.issuedAt,
      });
    },

    /** 依冷卻與期限決定抑制、重用或輪替。 */
    prepareDelivery(input: {
      purpose: NewsletterCredentialPurpose;
      subscriptionId: string;
      existing?: NewsletterCredential | null;
    }): PreparedCredentialDelivery {
      const now = deps.now();
      const existing = input.existing;
      if (!existing) return { action: "issued", ...issueAt({ ...input, now }) };

      const elapsedSinceDelivery = now.getTime() - existing.deliveryRequestedAt.getTime();
      if (elapsedSinceDelivery < CREDENTIAL_DELIVERY_COOLDOWN_MS) return { action: "suppressed" };

      if (existing.expiresAt.getTime() <= now.getTime()) {
        return { action: "rotated", ...issueAt({ ...input, now }) };
      }

      const token = deriveToken({
        secret: requireSigningSecret(),
        purpose: input.purpose,
        subscriptionId: input.subscriptionId,
        nonce: existing.nonce,
        issuedAt: existing.issuedAt,
      });
      // Secret 輪替後無法重建舊 token；須連同 hash 與中繼資料一起換發。
      if (hashNewsletterCredentialToken(token) !== existing.tokenHash) {
        return { action: "rotated", ...issueAt({ ...input, now }) };
      }

      return {
        action: "reused",
        token,
        credential: Object.freeze({ ...existing, deliveryRequestedAt: now }),
      };
    },
  };
}
