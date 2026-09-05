import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(process.cwd(), "..");
const readRepositoryFile = (relativePath: string) =>
  readFileSync(path.join(repositoryRoot, relativePath), "utf8");

describe("Newsletter lifecycle documentation contract", () => {
  it("documents every public lifecycle API, safe response matrix, admin status, and aggregate Cron", () => {
    const api = readRepositoryFile("docs/api.md");

    for (const route of [
      "/api/newsletter/subscribe",
      "/api/newsletter/confirm",
      "/api/newsletter/manage-request",
      "/api/newsletter/unsubscribe",
      "/api/admin/subscribers",
      "/api/cron/publish-scheduled",
    ]) {
      expect(api).toContain(route);
    }
    expect(api).toMatch(/202[\s\S]*400[\s\S]*429[\s\S]*500[\s\S]*503/);
    expect(api).toContain("URL fragment");
    expect(api).toContain("PENDING | CONFIRMED | UNSUBSCRIBED");
    expect(api).toContain("aggregate");
  });

  it("provides an actionable deployment and recovery runbook without real credentials", () => {
    const deployment = readRepositoryFile("docs/deployment.md");
    const runbook = readRepositoryFile("docs/runbooks/newsletter-consent-lifecycle.md");

    expect(deployment).toContain("newsletter-consent-lifecycle.md");
    for (const term of [
      "RESEND_API_KEY",
      "NEWSLETTER_FROM_EMAIL",
      "NEWSLETTER_REPLY_TO_EMAIL",
      "NEWSLETTER_PRIVACY_EMAIL",
      "NEWSLETTER_TOKEN_SECRET",
      "showNewsletter=false",
      "open/click tracking",
      "count checksum",
      "legacy",
      "30 天",
      "forward-fix",
      "每 5 分鐘",
      "401",
    ]) {
      expect(runbook).toContain(term);
    }
    expect(runbook).not.toMatch(/re_[A-Za-z0-9]{20,}/);
  });

  it("ships a five-minute server cron example using an Authorization header", () => {
    const cron = readRepositoryFile("ops/cron/lin-blog-maintenance.cron.example");
    const runner = readRepositoryFile("scripts/run-maintenance.sh");

    expect(cron).toMatch(/^\*\/5 \* \* \* \*/m);
    expect(runner).toContain("Authorization: Bearer");
    expect(runner).toContain("/api/cron/publish-scheduled");
    expect(runner).not.toMatch(/publish-scheduled\?[^\s"']*secret/i);
  });
});
