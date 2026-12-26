import { createHash, randomUUID } from "node:crypto";
import { createNewsletterUseCases } from "@/modules/newsletter/application/use-cases";
import { createNewsletterDispatcher } from "@/modules/newsletter/application/dispatch";
import type { NewsletterDeliveryRepository } from "@/modules/newsletter/application/delivery-ports";
import type { TransactionalEmailMessage, TransactionalEmailSendResult } from "@/modules/newsletter/application/ports";
import { createNewsletterCredentialService } from "@/modules/newsletter/infrastructure/credentials/newsletter-credential";
import { newsletterSubscriptionWriteRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-write.repository.prisma";
import { newsletterSubscriptionListRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/newsletter-subscription-list.repository.prisma";
import { newsletterDeliveryRepositoryPrisma } from "@/modules/newsletter/infrastructure/prisma/delivery.repository.prisma";

/** 真實交易／配額邊界；只控制 clock 與外部服務，不發出真實 Email。 */
export function newsletterIntegrationStack(options: {
  getSiteName?: () => Promise<string>;
  deferred?: boolean; fingerprint?: string; testRecipient?: string; now?: Date; repo?: NewsletterDeliveryRepository;
  send?: (message: TransactionalEmailMessage) => Promise<TransactionalEmailSendResult>;
} = {}) {
  let now = options.now ?? new Date("2026-09-05T12:00:00Z");
  const messages: Array<{ message: TransactionalEmailMessage; key: string; at: Date }> = [];
  const credentials = createNewsletterCredentialService({ secret: "integration-secret-with-at-least-32-characters", now: () => now });
  const context = { siteUrl: "https://example.test", privacyEmail: "privacy@example.test" };
  const useCases = createNewsletterUseCases({
    writeRepo: newsletterSubscriptionWriteRepositoryPrisma, listRepo: newsletterSubscriptionListRepositoryPrisma, credentialService: credentials,
    captchaVerifier: { verify: async () => ({ ok: true }) }, rateLimiter: { check: async () => ({ allowed: true }) },
    getAcquisitionConfig: async () => ({ delivery: options.deferred ? null : context }), now: () => now, createId: randomUUID,
  });
  const worker = createNewsletterDispatcher({
    warn: () => undefined,
    repo: options.repo ?? newsletterDeliveryRepositoryPrisma, now: () => now, createId: randomUUID,
    sleep: async (ms) => { now = new Date(now.getTime() + ms); },
    hashPayload: (message) => createHash("sha256").update(JSON.stringify(message)).digest("hex"),
    getRuntime: async () => ({ testRecipient: options.testRecipient, fingerprint: options.fingerprint ?? "controlled-configuration", context: { ...context, siteName: await options.getSiteName?.() ?? "Lin Blog" }, credentialService: credentials,
      sender: { idempotent: true, async send(message, input) {
        messages.push({ message, key: input.idempotencyKey, at: now });
        return options.send ? options.send(message) : { status: "sent" };
      } },
    }),
  });
  return { useCases, worker, messages, setNow: (date: Date) => { now = date; }, getNow: () => now };
}
