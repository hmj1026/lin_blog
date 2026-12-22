import { describe, expect, it } from "vitest";
import { getPendingRequestDeadline } from "@/modules/newsletter/domain/request-policy";

describe("Pending request retention", () => {
  it.each([
    ["2026-02-01T00:00:00Z", "2026-03-03T00:00:00Z"],
    ["2026-06-25T00:00:00Z", "2026-07-01T00:00:00Z"],
  ])("uses the earlier deadline after first provider acceptance at %s", (accepted, expected) => {
    expect(getPendingRequestDeadline({ requestedAt: new Date("2026-01-02T00:00:00Z"), request: {
      expiresAt: new Date("2026-07-01T00:00:00Z"), firstAcceptedAt: new Date(accepted),
    } })).toEqual(new Date(expected));
  });
});
