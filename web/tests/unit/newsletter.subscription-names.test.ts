import { describe, expect, expectTypeOf, it } from "vitest";
import * as domain from "@/modules/newsletter/domain";
import type * as ports from "@/modules/newsletter/application/ports";

describe("訂閱關係的相容匯出", () => {
  it("舊名稱與正式名稱指向同一個函式或常數", () => {
    expect(domain.MAX_SUBSCRIBER_NAME_LENGTH).toBe(domain.MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH);
    expect(domain.MAX_SUBSCRIBER_EMAIL_LENGTH).toBe(domain.MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH);
    expect(domain.normalizeSubscriberEmail).toBe(domain.normalizeNewsletterSubscriptionEmail);
    expect(domain.normalizeSubscriberStatus).toBe(domain.normalizeNewsletterSubscriptionStatus);
    expect(domain.validateSubscriberInput).toBe(domain.validateNewsletterSubscriptionInput);
    expect(domain.validateOptionalSubscriberName).toBe(domain.validateOptionalNewsletterSubscriptionName);
    expect(domain.canTransitionSubscriberStatus).toBe(domain.canTransitionNewsletterSubscriptionStatus);
    expect(domain.isSubscriberDeliverable).toBe(domain.isDeliverableSubscriber);
  });

  it("新舊名稱的型別相同", () => {
    expectTypeOf<domain.SubscriberStatus>().toEqualTypeOf<domain.NewsletterSubscriptionStatus>();
    expectTypeOf<domain.ValidatedSubscriberInput>().toEqualTypeOf<domain.ValidatedNewsletterSubscriptionInput>();
    expectTypeOf<domain.SubscriberFieldErrors>().toEqualTypeOf<domain.NewsletterSubscriptionFieldErrors>();
    expectTypeOf<domain.SubscriberValidationResult>().toEqualTypeOf<domain.NewsletterSubscriptionValidationResult>();
    expectTypeOf<domain.OptionalSubscriberNameValidationResult>().toEqualTypeOf<domain.OptionalNewsletterSubscriptionNameValidationResult>();
    expectTypeOf<domain.SubscriberLifecycle>().toEqualTypeOf<domain.NewsletterSubscriptionLifecycle>();
    expectTypeOf<ports.SubscriberRecord>().toEqualTypeOf<ports.NewsletterSubscriptionRecord>();
    expectTypeOf<ports.SubscriberMutation<string>>().toEqualTypeOf<ports.NewsletterSubscriptionMutation<string>>();
    expectTypeOf<ports.SubscriberWriteRepository>().toEqualTypeOf<ports.NewsletterSubscriptionWriteRepository>();
    expectTypeOf<ports.SubscriberListItem>().toEqualTypeOf<ports.NewsletterSubscriptionListItem>();
    expectTypeOf<ports.SubscriberListResult>().toEqualTypeOf<ports.NewsletterSubscriptionListResult>();
    expectTypeOf<ports.SubscriberListPage>().toEqualTypeOf<ports.NewsletterSubscriptionListPage>();
    expectTypeOf<ports.SubscriberStatusCounts>().toEqualTypeOf<ports.NewsletterSubscriptionStatusCounts>();
    expectTypeOf<ports.SubscriberListRepository>().toEqualTypeOf<ports.NewsletterSubscriptionListRepository>();
    expectTypeOf<ports.SubscriberRetentionRepository>().toEqualTypeOf<ports.NewsletterSubscriptionRetentionRepository>();
  });
});

describe("文章通知寄送資格", () => {
  const current = domain.NEWSLETTER_CONSENT_NOTICE_VERSION;

  it.each([
    ["PENDING", current, false],
    ["PENDING", "舊版", false],
    ["CONFIRMED", current, true],
    ["CONFIRMED", "舊版", false],
    ["UNSUBSCRIBED", current, false],
    ["UNSUBSCRIBED", "舊版", false],
  ] as const)("狀態 %s、同意版本 %s 的寄送資格為 %s", (status, consentNoticeVersion, expected) => {
    const input = { status, consentNoticeVersion };
    const eligible = domain.isDeliverableSubscriber(input);
    expect(eligible).toBe(expected);
    if (eligible) {
      expectTypeOf(input).toMatchTypeOf<domain.DeliverableSubscriber>();
    }
  });
});
