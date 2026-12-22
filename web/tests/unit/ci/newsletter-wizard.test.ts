import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Newsletter wizard shell compatibility", () => {
  it("prints the configuration path beside Chinese punctuation with nounset enabled", () => {
    const script = readFileSync(path.resolve(process.cwd(), "../scripts/setup-newsletter.sh"), "utf8");
    const prompt = script.split("\n").find((line) => line.startsWith('note "設定檔：'));
    expect(prompt).toBeDefined();

    const output = execFileSync("/bin/bash", ["-c", [
      "set -eu",
      "ENV_FILE=/tmp/newsletter-fixture.env",
      "note() { printf '%s\\n' \"$1\"; }",
      prompt,
    ].join("\n")], { encoding: "utf8" });

    expect(output).toContain("設定檔：/tmp/newsletter-fixture.env（只含本次 Newsletter 設定");
  });

  it("captures every required runtime value without performing deployment work", () => {
    const script = readFileSync(path.resolve(process.cwd(), "../scripts/setup-newsletter.sh"), "utf8");
    const stages = script.slice(script.indexOf("# STAGES:"));

    for (const key of [
      "RESEND_API_KEY",
      "NEWSLETTER_FROM_EMAIL",
      "NEWSLETTER_REPLY_TO_EMAIL",
      "NEWSLETTER_PRIVACY_EMAIL",
      "NEWSLETTER_TEST_EMAIL",
      "NEWSLETTER_TOKEN_SECRET",
      "CRON_SECRET",
      "NEXT_PUBLIC_SITE_URL",
      "NEXT_PUBLIC_RECAPTCHA_SITE_KEY",
      "RECAPTCHA_SECRET_KEY",
      "RECAPTCHA_ALLOWED_HOSTNAMES",
    ]) {
      expect(stages).toContain(`write_env ${key}`);
    }

    expect(stages).toContain("這個片段必須合併到既有完整 .env");
    expect(stages).toContain("不會部署、執行 migration、呼叫 maintenance、寄信或啟用");
    expect(stages).toContain("body.data?.newsletterEmailEnabled === false");
    expect(stages).toContain("保留目前的收集開關");
    expect(stages).toContain("舊版站點沒有獨立寄信開關");
    expect(stages).not.toMatch(/\b(?:docker compose|prisma migrate|curl .*cron\/publish-scheduled)\b/);
    expect(stages.match(/set_secret /g)).toHaveLength(2);
  });
});
