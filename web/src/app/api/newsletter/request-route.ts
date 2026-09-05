import "server-only";

import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/lib/api-utils";
import { logger } from "@/lib/logger";
import {
  sendNewsletterDelivery,
  getNewsletterClientSource,
  getNewsletterHostname,
  maskNewsletterEmail,
  type NewsletterRequestResult,
} from "@/modules/newsletter";
import { MAX_SUBSCRIBER_EMAIL_LENGTH, MIN_DEFERRED_RETENTION_DAYS, MAX_DEFERRED_RETENTION_DAYS } from "@/modules/newsletter/client";

const GENERIC_INVALID_MESSAGE = "輸入內容有誤，請確認後再試";
const GENERIC_RATE_LIMIT_MESSAGE = "請求過於頻繁，請稍後再試";
const GENERIC_UNAVAILABLE_MESSAGE = "訂閱服務目前無法使用，請稍後再試";
const GENERIC_SERVER_ERROR_MESSAGE = "系統發生錯誤，請稍後再試";

const requestSchema = z.object({
  email: z.string().max(MAX_SUBSCRIBER_EMAIL_LENGTH),
  captchaToken: z.string().max(4096),
  retentionDays: z.number().int().min(MIN_DEFERRED_RETENTION_DAYS).max(MAX_DEFERRED_RETENTION_DAYS).optional(),
});

type AcquisitionRequest = Readonly<{
  email: string;
  captchaToken: string;
  retentionDays?: number;
  sourceKey: string;
  hostname?: string;
}>;

/** 建立帶 Retry-After 的泛化 429 response。 */
function rateLimitedResponse(retryAfterSeconds: number) {
  return NextResponse.json(
    { success: false, message: GENERIC_RATE_LIMIT_MESSAGE },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
  );
}

/** 記錄 acquisition 結果，不記錄 Email、IP、CAPTCHA 或 delivery command。 */
function logResult(
  eventPrefix: string,
  requestId: string,
  emailHash: string,
  result: NewsletterRequestResult
): void {
  const context = { requestId, emailHash, result: result.status };
  if (result.status === "captcha-failed") {
    logger.warn(`${eventPrefix}.result`, { ...context, reason: result.reason });
  } else if (result.status === "rate-limited" || result.status === "unavailable") {
    logger.warn(`${eventPrefix}.result`, context);
  } else {
    logger.info(`${eventPrefix}.result`, context);
  }
}

/**
 * Subscribe 與 management-link request 的共用 thin HTTP adapter。
 * 固定 schema、來源推導、response matrix 與 post-response delivery 語意。
 */
export async function handleNewsletterAcquisitionRequest(
  request: Request,
  eventPrefix: "newsletter.subscribe" | "newsletter.manage_request",
  execute: (input: AcquisitionRequest) => Promise<NewsletterRequestResult>
) {
  const requestId = randomUUID();
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError(GENERIC_INVALID_MESSAGE, 400);
  }

  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) return jsonError(GENERIC_INVALID_MESSAGE, 400);

  const emailHash = maskNewsletterEmail(parsed.data.email.trim().toLowerCase());
  try {
    const result = await execute({
      email: parsed.data.email,
      captchaToken: parsed.data.captchaToken,
      ...(parsed.data.retentionDays === undefined ? {} : { retentionDays: parsed.data.retentionDays }),
      sourceKey: getNewsletterClientSource(request.headers),
      hostname: getNewsletterHostname(request.headers),
    });
    logResult(eventPrefix, requestId, emailHash, result);

    switch (result.status) {
      case "accepted":
        if (result.delivery) {
          const delivery = result.delivery;
          after(async () => {
            try {
              await sendNewsletterDelivery(delivery);
            } catch {
              logger.error("newsletter.email.send_failure", {
                purpose: delivery.purpose,
                code: "UNEXPECTED_ERROR",
              });
            }
          });
        }
        return jsonOk({ accepted: true }, { status: 202 });
      case "invalid":
      case "captcha-failed":
        return jsonError(GENERIC_INVALID_MESSAGE, 400);
      case "rate-limited":
        return rateLimitedResponse(result.retryAfterSeconds);
      case "unavailable":
        return jsonError(GENERIC_UNAVAILABLE_MESSAGE, 503);
    }
  } catch {
    logger.error(`${eventPrefix}.error`, { requestId, code: "UNEXPECTED_ERROR" });
    return jsonError(GENERIC_SERVER_ERROR_MESSAGE, 500);
  }
}
