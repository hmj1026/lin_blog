export { NEWSLETTER_CONSENT_NOTICE_VERSION } from "./newsletter-subscription";

// 別名只供 #76、#77 遷移期間使用。
export {
  /** @deprecated 改用 MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH。 */
  MAX_NEWSLETTER_SUBSCRIPTION_NAME_LENGTH as MAX_SUBSCRIBER_NAME_LENGTH,
  /** @deprecated 改用 MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH。 */
  MAX_NEWSLETTER_SUBSCRIPTION_EMAIL_LENGTH as MAX_SUBSCRIBER_EMAIL_LENGTH,
  /** @deprecated 改用 NewsletterSubscriptionStatus。 */
  type NewsletterSubscriptionStatus as SubscriberStatus,
  /** @deprecated 改用 ValidatedNewsletterSubscriptionInput。 */
  type ValidatedNewsletterSubscriptionInput as ValidatedSubscriberInput,
  /** @deprecated 改用 NewsletterSubscriptionFieldErrors。 */
  type NewsletterSubscriptionFieldErrors as SubscriberFieldErrors,
  /** @deprecated 改用 NewsletterSubscriptionValidationResult。 */
  type NewsletterSubscriptionValidationResult as SubscriberValidationResult,
  /** @deprecated 改用 OptionalNewsletterSubscriptionNameValidationResult。 */
  type OptionalNewsletterSubscriptionNameValidationResult as OptionalSubscriberNameValidationResult,
  /** @deprecated 改用 NewsletterSubscriptionLifecycle。 */
  type NewsletterSubscriptionLifecycle as SubscriberLifecycle,
  /** @deprecated 改用 normalizeNewsletterSubscriptionEmail。 */
  normalizeNewsletterSubscriptionEmail as normalizeSubscriberEmail,
  /** @deprecated 改用 normalizeNewsletterSubscriptionStatus。 */
  normalizeNewsletterSubscriptionStatus as normalizeSubscriberStatus,
  /** @deprecated 改用 validateNewsletterSubscriptionInput。 */
  validateNewsletterSubscriptionInput as validateSubscriberInput,
  /** @deprecated 改用 validateOptionalNewsletterSubscriptionName。 */
  validateOptionalNewsletterSubscriptionName as validateOptionalSubscriberName,
  /** @deprecated 改用 canTransitionNewsletterSubscriptionStatus。 */
  canTransitionNewsletterSubscriptionStatus as canTransitionSubscriberStatus,
  /** @deprecated 改用 isDeliverableSubscriber。 */
  isDeliverableSubscriber as isSubscriberDeliverable,
} from "./newsletter-subscription";
