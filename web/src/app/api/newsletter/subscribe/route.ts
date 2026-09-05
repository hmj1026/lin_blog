import { newsletterUseCases } from "@/modules/newsletter";
import { handleNewsletterAcquisitionRequest } from "../request-route";

export const dynamic = "force-dynamic";

/** POST /api/newsletter/subscribe — Email-only、非列舉式訂閱申請。 */
export async function POST(request: Request) {
  return handleNewsletterAcquisitionRequest(request, "newsletter.subscribe", (input) =>
    newsletterUseCases.subscribe(input)
  );
}
