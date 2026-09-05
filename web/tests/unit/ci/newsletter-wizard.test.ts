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
});
