import "server-only";

/** 供頁面草稿使用：固定頁面的草稿驗證，以及在呼叫端交易內寫入公開資料。 */
export type { SitePageRecord } from "./domain/site-page";
export type { ServicesPage } from "./domain/services-page";
export { parseCollaborationDraft, parsePublishableCollaboration } from "./application/collaboration-draft";
export { parsePublishableServices, parseServicesDraft } from "./application/services-draft";
export { writeCollaboration } from "./infrastructure/prisma/write-collaboration";
export { writeServices } from "./infrastructure/prisma/write-services";
