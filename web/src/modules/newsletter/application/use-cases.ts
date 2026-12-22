import type {
  CaptchaVerifier,
  NewsletterCredentialService,
  NewsletterRateLimiter,
  SubscriberListRepository,
  SubscriberRetentionRepository,
  SubscriberWriteRepository,
} from "./ports";
import {
  createSubscriptionAcquisitionActions,
  type NewsletterAcquisitionConfig,
} from "./subscription-acquisition-actions";
import { createSubscriptionLifecycleActions } from "./subscription-lifecycle-actions";
import { createRetentionActions } from "./retention-actions";
import { createSubscriberQueryActions } from "./subscriber-query-actions";

export {
  DEFAULT_SUBSCRIBER_PAGE_SIZE,
  MAX_SUBSCRIBER_PAGE,
  MAX_SUBSCRIBER_PAGE_SIZE,
} from "./subscriber-query-actions";
export type {
  NewsletterAcquisitionConfig,
  NewsletterEmailContext,
  NewsletterRequestResult,
} from "./subscription-acquisition-actions";
export type { ConfirmSubscriptionResult, UnsubscribeResult } from "./subscription-lifecycle-actions";

/** 組成完整 Newsletter façade 所需的 application ports。 */
type NewsletterUseCaseDependencies = {
  writeRepo: SubscriberWriteRepository;
  captchaVerifier: CaptchaVerifier;
  rateLimiter: NewsletterRateLimiter;
  credentialService: NewsletterCredentialService;
  getAcquisitionConfig: () => Promise<NewsletterAcquisitionConfig | null>;
  now: () => Date;
  createId: () => string;
  listRepo?: SubscriberListRepository;
  retentionRepo?: SubscriberRetentionRepository;
  isDeliveryReady?: () => Promise<boolean>;
};

/** 將單一職責 Newsletter actions 組成相容 façade。 */
export function createNewsletterUseCases(deps: NewsletterUseCaseDependencies) {
  return {
    ...createSubscriptionAcquisitionActions(deps),
    ...createSubscriptionLifecycleActions(deps),
    ...createRetentionActions(deps),
    ...createSubscriberQueryActions(deps),
  };
}

export type NewsletterUseCases = ReturnType<typeof createNewsletterUseCases>;
