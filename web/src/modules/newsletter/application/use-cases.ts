import type {
  CaptchaVerifier,
  NewsletterCredentialService,
  NewsletterRateLimiter,
  NewsletterSubscriptionListRepository,
  NewsletterSubscriptionRetentionRepository,
  NewsletterSubscriptionWriteRepository,
} from "./ports";
import {
  createSubscriptionAcquisitionActions,
  type NewsletterAcquisitionConfig,
} from "./subscription-acquisition-actions";
import { createSubscriptionLifecycleActions } from "./subscription-lifecycle-actions";
import { createRetentionActions } from "./retention-actions";
import { createNewsletterSubscriptionQueryActions } from "./newsletter-subscription-query-actions";

export {
  DEFAULT_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE,
  MAX_NEWSLETTER_SUBSCRIPTION_PAGE_SIZE,
} from "./newsletter-subscription-query-actions";
export type {
  NewsletterAcquisitionConfig,
  NewsletterEmailContext,
  NewsletterRequestResult,
} from "./subscription-acquisition-actions";
export type { ConfirmSubscriptionResult, UnsubscribeResult } from "./subscription-lifecycle-actions";

/** 組成完整 Newsletter façade 所需的 application ports。 */
type NewsletterUseCaseDependencies = {
  writeRepo: NewsletterSubscriptionWriteRepository;
  captchaVerifier: CaptchaVerifier;
  rateLimiter: NewsletterRateLimiter;
  credentialService: NewsletterCredentialService;
  getAcquisitionConfig: () => Promise<NewsletterAcquisitionConfig | null>;
  now: () => Date;
  createId: () => string;
  listRepo?: NewsletterSubscriptionListRepository;
  retentionRepo?: NewsletterSubscriptionRetentionRepository;
  isDeliveryReady?: () => Promise<boolean>;
};

/** 將單一職責 Newsletter actions 組成相容 façade。 */
export function createNewsletterUseCases(deps: NewsletterUseCaseDependencies) {
  return {
    ...createSubscriptionAcquisitionActions(deps),
    ...createSubscriptionLifecycleActions(deps),
    ...createRetentionActions(deps),
    ...createNewsletterSubscriptionQueryActions(deps),
  };
}

export type NewsletterUseCases = ReturnType<typeof createNewsletterUseCases>;
