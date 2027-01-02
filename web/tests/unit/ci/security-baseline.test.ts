import { readFileSync } from "node:fs";
import path from "node:path";
import { hasRemoteMatch } from "next/dist/shared/lib/match-remote-pattern";
import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config.mjs";

const WEB_ROOT = path.resolve(__dirname, "../../..");

/** 以 Next.js 圖片最佳化端點實際使用的比對函式，判斷外部網址是否放行。 */
const isRemoteImageAllowed = (url: string) =>
  hasRemoteMatch([], nextConfig.images?.remotePatterns ?? [], new URL(url));

describe("外部圖片網域清單", () => {
  it("放行站方 CDN 的圖片", () => {
    expect(isRemoteImageAllowed("https://cdn.linstar.win/uploads/a.webp")).toBe(true);
  });

  it.each([
    ["未列入的網域", "https://example.com/a.png"],
    ["以 CDN 名稱開頭的其他網域", "https://cdn.linstar.win.example.com/a.png"],
    ["CDN 的子網域", "https://x.cdn.linstar.win/a.png"],
    ["非 HTTPS 的 CDN 網址", "http://cdn.linstar.win/a.png"],
  ])("拒絕%s", (_label, url) => {
    expect(isRemoteImageAllowed(url)).toBe(false);
  });
});

describe("安全修補版本基準", () => {
  it("lockfile 只有一份 sharp，與 Next.js 共用", () => {
    const lock = readFileSync(path.join(WEB_ROOT, "pnpm-lock.yaml"), "utf8");
    const packages = lock.split(/^packages:\r?\n/m)[1]?.split(/^\S/m)[0] ?? "";
    const copies = packages.match(/^  '?sharp@[^:\s']+'?:$/gm) ?? [];
    const snapshots = lock.split(/^snapshots:\r?\n/m)[1]?.split(/^\S/m)[0] ?? "";
    const snapshotCopies = snapshots.match(/^  '?sharp@[^:\s']+'?:$/gm) ?? [];

    expect(copies).toHaveLength(1);
    expect(copies[0]?.match(/^  '?sharp@([^:\s']+)/)?.[1]).toMatch(/^\d+\.\d+\.\d+/);
    expect(snapshotCopies).toHaveLength(1);
  });

  it("Dockerfile 的 Node.js 映像固定到修補版本", () => {
    const dockerfile = readFileSync(path.join(WEB_ROOT, "Dockerfile"), "utf8");

    expect(dockerfile).toMatch(/^FROM node:\d+\.\d+\.\d+-slim AS base$/m);
  });
});
