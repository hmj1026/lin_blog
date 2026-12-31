import "server-only";

/** 供頁面草稿使用：合作邀約的草稿驗證，以及在呼叫端交易內寫入公開資料。 */
export type { SitePageRecord } from "./domain/site-page";
export { parseCollaborationDraft, parsePublishableCollaboration } from "./application/collaboration-draft";
export { writeCollaboration } from "./infrastructure/prisma/write-collaboration";
