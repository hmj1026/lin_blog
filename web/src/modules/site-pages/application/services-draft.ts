import { badRequest } from "@/lib/errors";
import { findServicesProblems, servicesPageSchema, type ServicesPage } from "../domain/services-page";

/** 只檢查結構與長度，允許尚未填完。 */
export const parseServicesDraft = (payload: unknown): ServicesPage => servicesPageSchema.parse(payload);

/** 發布前的完整檢查；失敗時逐項指出需要處理的欄位。 */
export function parsePublishableServices(content: unknown): ServicesPage {
  const page = parseServicesDraft(content);
  const problems = findServicesProblems(page);
  if (problems.length) throw badRequest(problems.map(({ message }) => message).join("\n"));
  return page;
}
