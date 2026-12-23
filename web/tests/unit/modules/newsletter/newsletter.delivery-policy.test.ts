import { describe, expect, it } from "vitest";
import { classifyBackfillCandidate, emptyBackfillCounts, type BackfillCandidate } from "@/modules/newsletter/domain/backfill-policy";
import { determineDeliveryOutcome } from "@/modules/newsletter/domain/delivery-outcome";
import { deliveryQuotaPeriods, isWithinDeliveryRetryWindow, nextDeliveryRetry, suppressNewDelivery, validateNewsletterBudgets } from "@/modules/newsletter/domain/delivery-policy";
import { DEFERRED_NOTICE_VERSION } from "@/modules/newsletter/domain/request-policy";

const NOW = new Date("2026-09-10T12:00:00Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (offset: number) => new Date(NOW.getTime() + offset);

describe("Delivery outcome", () => {
  const first = { attempts: 1, firstAttemptAt: at(-MINUTE), uncertain: false, quotaReservedAt: at(-MINUTE) };

  it("completes an accepted delivery and keeps its quota", () => {
    expect(determineDeliveryOutcome(first, { status: "sent" }, NOW)).toEqual({
      status: "ACCEPTED", uncertain: false, nextAttemptAt: null, shouldReleaseQuota: false, firstPossibleAcceptanceAt: NOW,
      pause: null, acceptedAt: NOW, completedAt: NOW, errorCode: null, quotaReservedAt: first.quotaReservedAt,
    });
  });

  it("dates retention from the first attempt when an earlier attempt may have been accepted", () => {
    const outcome = determineDeliveryOutcome({ ...first, attempts: 2, uncertain: true }, { status: "sent" }, NOW);
    expect(outcome).toMatchObject({ status: "ACCEPTED", firstPossibleAcceptanceAt: first.firstAttemptAt, acceptedAt: NOW });
  });

  it("falls back to now when an uncertain delivery has no recorded first attempt", () => {
    const job = { ...first, firstAttemptAt: null, uncertain: true };
    expect(determineDeliveryOutcome(job, { status: "sent" }, NOW).firstPossibleAcceptanceAt).toEqual(NOW);
    expect(determineDeliveryOutcome(job, { status: "unknown", code: "PROVIDER_ERROR" }, NOW)).toMatchObject({ firstPossibleAcceptanceAt: NOW, nextAttemptAt: null });
  });

  it("schedules an unknown result without releasing quota or completing it", () => {
    expect(determineDeliveryOutcome(first, { status: "unknown", code: "TRANSPORT_ERROR" }, NOW)).toMatchObject({
      status: "UNKNOWN", uncertain: true, nextAttemptAt: at(5 * MINUTE), shouldReleaseQuota: false, firstPossibleAcceptanceAt: first.firstAttemptAt,
      pause: null, acceptedAt: null, completedAt: null, errorCode: "TRANSPORT_ERROR", quotaReservedAt: first.quotaReservedAt,
    });
  });

  it.each([[600, 10 * MINUTE, 10 * MINUTE], [undefined, 5 * MINUTE, MINUTE]])("retries a rate limit with Retry-After %s and pauses the worker", (retryAfterSeconds, retry, pause) => {
    expect(determineDeliveryOutcome(first, { status: "failed", code: "RATE_LIMITED", retryAfterSeconds }, NOW)).toMatchObject({
      status: "RETRYABLE", nextAttemptAt: at(retry), pause: { code: "RATE_LIMITED", until: at(pause) }, completedAt: null,
      shouldReleaseQuota: true, quotaReservedAt: null, firstPossibleAcceptanceAt: null,
    });
  });

  it("fails a rate limit once every retry is used", () => {
    expect(determineDeliveryOutcome({ ...first, attempts: 4 }, { status: "failed", code: "RATE_LIMITED" }, NOW)).toMatchObject({ status: "FAILED", nextAttemptAt: null, completedAt: NOW });
  });

  it("pauses without an end on rejected credentials but not on an invalid request", () => {
    expect(determineDeliveryOutcome(first, { status: "failed", code: "AUTHENTICATION" }, NOW)).toMatchObject({ status: "FAILED", pause: { code: "AUTHENTICATION", until: null }, shouldReleaseQuota: true });
    expect(determineDeliveryOutcome(first, { status: "failed", code: "INVALID_REQUEST" }, NOW)).toMatchObject({ status: "FAILED", pause: null, errorCode: "INVALID_REQUEST" });
  });

  it("never lets a later rejection overwrite a possible acceptance", () => {
    expect(determineDeliveryOutcome({ ...first, uncertain: true }, { status: "failed", code: "INVALID_REQUEST" }, NOW)).toMatchObject({
      status: "UNKNOWN", uncertain: true, shouldReleaseQuota: false, completedAt: null, quotaReservedAt: first.quotaReservedAt, firstPossibleAcceptanceAt: first.firstAttemptAt,
    });
  });
});

describe("Delivery retry window", () => {
  it.each([[1, 5 * MINUTE], [2, 30 * MINUTE], [3, 2 * HOUR]])("backs off after attempt %i", (attempts, delay) => {
    expect(nextDeliveryRetry({ attempts, firstAttemptAt: NOW, now: NOW })).toEqual(at(delay));
  });

  it("stops after the last attempt, without a first attempt, or at the 23-hour boundary", () => {
    expect(nextDeliveryRetry({ attempts: 4, firstAttemptAt: NOW, now: NOW })).toBeNull();
    expect(nextDeliveryRetry({ attempts: 1, firstAttemptAt: null, now: NOW })).toBeNull();
    expect(nextDeliveryRetry({ attempts: 1, firstAttemptAt: at(5 * MINUTE - 23 * HOUR), now: NOW })).toBeNull();
    expect(nextDeliveryRetry({ attempts: 1, firstAttemptAt: at(5 * MINUTE - 23 * HOUR + 1), now: NOW })).toEqual(at(5 * MINUTE));
  });

  it.each([
    [3, NOW, true], [4, NOW, false], [1, null, false], [1, at(1), false], [1, at(-23 * HOUR), false], [1, at(1 - 23 * HOUR), true],
  ])("attempts=%s first=%s is inside the window: %s", (attempts, firstAttemptAt, expected) => {
    expect(isWithinDeliveryRetryWindow({ attempts, firstAttemptAt }, NOW)).toBe(expected);
  });
});

describe("New delivery suppression", () => {
  it("allows the first delivery", () => {
    expect(suppressNewDelivery(null, NOW)).toBe(false);
  });

  it.each(["QUEUED", "RETRYABLE", "SENDING", "UNKNOWN"])("suppresses while a delivery is %s", (status) => {
    expect(suppressNewDelivery({ status, requestedAt: at(-48 * HOUR), lastAttemptAt: null }, NOW)).toBe(true);
  });

  it("measures the ten-minute cooldown from the last attempt, else the request", () => {
    const old = at(-HOUR);
    expect(suppressNewDelivery({ status: "ACCEPTED", requestedAt: old, lastAttemptAt: at(1 - 10 * MINUTE) }, NOW)).toBe(true);
    expect(suppressNewDelivery({ status: "ACCEPTED", requestedAt: old, lastAttemptAt: at(-10 * MINUTE) }, NOW)).toBe(false);
    expect(suppressNewDelivery({ status: "FAILED", requestedAt: at(-MINUTE), lastAttemptAt: null }, NOW)).toBe(true);
  });
});

describe("Delivery budgets", () => {
  it("rolls quota periods over in UTC at year end", () => {
    expect(deliveryQuotaPeriods(new Date("2026-12-31T23:59:59Z"))).toEqual({
      day: "day:2026-12-31", month: "month:2026-12", nextDay: new Date("2027-01-01T00:00:00Z"), nextMonth: new Date("2027-01-01T00:00:00Z"),
    });
  });

  it.each([
    [80, 2400, 60, null], [80, 2400, 80, null], [80, 2400, 81, "補寄日預算不得高於全站日預算"],
    [0, 2400, 60, "寄信預算必須是 1–2147483647 的整數"], [80, 1.5, 60, "寄信預算必須是 1–2147483647 的整數"],
    [80, 2_147_483_648, 60, "寄信預算必須是 1–2147483647 的整數"],
  ])("validates daily=%s monthly=%s backfill=%s", (newsletterDailyLimit, newsletterMonthlyLimit, newsletterBackfillDailyLimit, expected) => {
    expect(validateNewsletterBudgets({ newsletterDailyLimit, newsletterMonthlyLimit, newsletterBackfillDailyLimit })).toBe(expected);
  });
});

describe("Backfill eligibility", () => {
  const candidate: BackfillCandidate = {
    subscriptionId: "subscription", requestId: "request", status: "PENDING", requestedAt: at(-HOUR), retentionDays: 180, source: "DEFERRED",
    noticeVersion: DEFERRED_NOTICE_VERSION, expiresAt: at(180 * 24 * HOUR), firstAcceptedAt: null, initialDeliveryId: null, hasPendingWork: false,
  };

  it.each<[string, Partial<BackfillCandidate>, string]>([
    ["an untouched deferred request", {}, "ELIGIBLE"],
    ["exactly 24 hours left", { expiresAt: at(24 * HOUR) }, "ELIGIBLE"],
    ["under 24 hours left", { expiresAt: at(24 * HOUR - 1) }, "INSUFFICIENT_TIME"],
    ["the deadline reached", { expiresAt: NOW }, "EXPIRED"],
    ["a confirmed subscription", { status: "CONFIRMED" }, "INACTIVE"],
    ["no request record", { requestId: null }, "LEGACY"],
    ["an online request", { source: "ONLINE" }, "LEGACY"],
    ["another notice version", { noticeVersion: "old" }, "LEGACY"],
    ["no expiry", { expiresAt: null }, "LEGACY"],
    ["no retention", { retentionDays: null }, "LEGACY"],
    ["fractional retention", { retentionDays: 30.5 }, "LEGACY"],
    ["retention below the minimum", { retentionDays: 29 }, "LEGACY"],
    ["retention above the maximum", { retentionDays: 366 }, "LEGACY"],
    ["a possible earlier acceptance", { firstAcceptedAt: at(-HOUR) }, "PROCESSED"],
    ["an initial delivery", { initialDeliveryId: "job" }, "PROCESSED"],
    ["pending work", { hasPendingWork: true }, "PROCESSED"],
  ])("classifies %s", (_label, change, expected) => {
    expect(classifyBackfillCandidate({ ...candidate, ...change }, { now: NOW })).toBe(expected);
  });

  it("accepts the batch's own job and rejects a replaced request", () => {
    expect(classifyBackfillCandidate({ ...candidate, initialDeliveryId: "job" }, { now: NOW, ownedInitialJobId: "job" })).toBe("ELIGIBLE");
    expect(classifyBackfillCandidate(candidate, { now: NOW, expectedRequestId: "request" })).toBe("ELIGIBLE");
    expect(classifyBackfillCandidate(candidate, { now: NOW, expectedRequestId: "older" })).toBe("PROCESSED");
  });

  it("starts every category at zero", () => {
    expect(emptyBackfillCounts()).toEqual({ ELIGIBLE: 0, PROCESSED: 0, INACTIVE: 0, EXPIRED: 0, INSUFFICIENT_TIME: 0, LEGACY: 0 });
  });
});
