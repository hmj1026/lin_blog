import { slugError } from "@/lib/validations/slug.schema";
import { InvalidSlugError } from "./errors";

export type Slug = string & { readonly __brand: "Posts.Slug" };

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function normalizeSlug(input: string): string {
  return input.trim().toLowerCase();
}

export function parseSlug(input: string): Slug {
  const normalized = normalizeSlug(input);
  if (!normalized || !SLUG_RE.test(normalized)) throw new InvalidSlugError("Invalid slug");
  return normalized as Slug;
}

const MAX_SLUG_LENGTH = 80;

function shorten(value: string, length: number) {
  return Array.from(value).slice(0, length).join("").replace(/-$/, "");
}

export function slugFromTitle(title: string): string {
  const base = title.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
  return shorten(base, MAX_SLUG_LENGTH);
}

export function nextAvailableSlug(base: string, used: ReadonlySet<string>): string {
  let candidate = base;
  for (let n = 2; used.has(candidate); n++) {
    const suffix = `-${n}`;
    candidate = shorten(base, MAX_SLUG_LENGTH - suffix.length) + suffix;
  }
  return candidate;
}

export function newSlugError(slug: string): string | null {
  return slugError(slug) ?? (/[\s%]/u.test(slug.trim()) ? "網址代稱不能包含空白或 %" : null);
}
