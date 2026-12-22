import { newsletterUseCases } from "@/modules/newsletter";
import { handleNewsletterAcquisitionRequest } from "../request-route";

// 公開快取不受影響：訂閱資料不顯示在公開頁

export const dynamic = "force-dynamic";

/** POST /api/newsletter/manage-request — 非列舉式管理連結申請。 */
export async function POST(request: Request) {
  return handleNewsletterAcquisitionRequest(request, "newsletter.manage_request", (input) =>
    newsletterUseCases.requestManagement(input)
  );
}
