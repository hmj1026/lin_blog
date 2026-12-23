import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const schema = readFileSync(resolve(process.cwd(), "prisma/schema.prisma"), "utf8");
const migrationPath = resolve(
  process.cwd(),
  "prisma/migrations/20260905010000_add_newsletter_consent_lifecycle/migration.sql"
);

/** 擷取 Prisma schema 中指定 model 的本文。 */
function modelBody(name: string): string {
  const match = schema.match(new RegExp(`model ${name} \\{([\\s\\S]*?)\\n\\}`));
  if (!match) throw new Error(`Missing Prisma model: ${name}`);
  return match[1];
}

describe("Newsletter Prisma schema contract", () => {
  it("訂閱關係保留生命週期、可空姓名與實體名稱", () => {
    const subscription = modelBody("NewsletterSubscription");

    expect(schema).toMatch(/enum NewsletterSubscriptionStatus\s*\{[\s\S]*PENDING[\s\S]*CONFIRMED[\s\S]*UNSUBSCRIBED/);
    expect(subscription).toContain('@@map("Subscriber")');
    expect(schema).toMatch(/enum NewsletterSubscriptionStatus\s*\{[^}]*@@map\("SubscriberStatus"\)/);
    for (const model of ["NewsletterDeliveryJob", "NewsletterBackfillPreviewMember"]) {
      expect(modelBody(model)).toMatch(/subscriptionId\s+String\??\s+@map\("subscriberId"\)/);
      expect(modelBody(model)).toMatch(/subscription\s+NewsletterSubscription\??\s+@relation\(fields: \[subscriptionId\]/);
    }
    expect(subscription).toMatch(/name\s+String\?/);
    expect(subscription).toMatch(/status\s+NewsletterSubscriptionStatus\s+@default\(PENDING\)/);
    expect(subscription).toMatch(/requestedAt\s+DateTime\s+@default\(now\(\)\)/);
    expect(subscription).toMatch(/confirmedAt\s+DateTime\?/);
    expect(subscription).toMatch(/lastUnsubscribedAt\s+DateTime\?/);
    expect(subscription).toMatch(/consentNoticeVersion\s+String/);
  });

  it("stores only rebuild metadata and hashes for both credential purposes", () => {
    const subscription = modelBody("NewsletterSubscription");

    for (const purpose of ["confirmation", "management"] as const) {
      expect(subscription).toMatch(new RegExp(`${purpose}TokenHash\\s+String\\?\\s+@unique`));
      expect(subscription).toMatch(new RegExp(`${purpose}Nonce\\s+String\\?`));
      expect(subscription).toMatch(new RegExp(`${purpose}IssuedAt\\s+DateTime\\?`));
      expect(subscription).toMatch(new RegExp(`${purpose}ExpiresAt\\s+DateTime\\?`));
      expect(subscription).toMatch(new RegExp(`${purpose}DeliveryRequestedAt\\s+DateTime\\?`));
    }

    expect(subscription).not.toMatch(/Token\s+String/);
  });

  it("declares lifecycle and retention query indexes", () => {
    const subscription = modelBody("NewsletterSubscription");

    expect(subscription).toContain("@@index([status, requestedAt])");
    expect(subscription).toContain("@@index([status, confirmedAt])");
    expect(subscription).toContain("@@index([confirmationExpiresAt])");
    expect(subscription).toContain("@@index([managementExpiresAt])");
  });

  it("migrates every legacy row at one fixed timestamp without confirming or mailing it", () => {
    const migration = readFileSync(migrationPath, "utf8");

    expect(migration).toContain("2026-09-05 00:00:00.000");
    expect(migration).toMatch(/UPDATE "Subscriber"[\s\S]*"status" = 'PENDING'/);
    expect(migration).toMatch(/UPDATE "Subscriber"[\s\S]*"name" = NULL/);
    expect(migration).toMatch(/UPDATE "Subscriber"[\s\S]*"consentNoticeVersion" = '2026-09-05-v1'/);
    expect(migration).not.toMatch(/"confirmedAt"\s*=\s*(?:CURRENT_TIMESTAMP|'[^']+')/);
    expect(migration).not.toMatch(/INSERT\s+INTO[\s\S]*(?:Email|Outbox|Message)/i);
  });
});
