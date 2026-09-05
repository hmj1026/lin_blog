import { newsletterUseCases } from "@/modules/newsletter";
import { handleNewsletterAcquisitionRequest } from "../request-route";

export const dynamic = "force-dynamic";

/** POST /api/newsletter/manage-request — 非列舉式管理連結申請。 */
export async function POST(request: Request) {
  return handleNewsletterAcquisitionRequest(request, "newsletter.manage_request", (input) =>
    newsletterUseCases.requestManagement(input)
  );
}
