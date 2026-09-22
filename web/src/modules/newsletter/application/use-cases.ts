import { createNewsletterActions, type NewsletterUseCaseDependencies } from "./newsletter-actions";

export {
  DEFAULT_SUBSCRIBER_PAGE_SIZE,
  MAX_SUBSCRIBER_PAGE,
  MAX_SUBSCRIBER_PAGE_SIZE,
} from "./newsletter-actions";
export type {
  ConfirmSubscriptionResult,
  NewsletterAcquisitionConfig,
  NewsletterDeliveryCommand,
  NewsletterEmailContext,
  NewsletterRequestResult,
  UnsubscribeResult,
} from "./newsletter-actions";

/** Newsletter application 的穩定組成入口。 */
export function createNewsletterUseCases(deps: NewsletterUseCaseDependencies) {
  return createNewsletterActions(deps);
}

export type NewsletterUseCases = ReturnType<typeof createNewsletterUseCases>;
