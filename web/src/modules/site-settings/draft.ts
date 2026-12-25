import "server-only";

/** 供頁面草稿使用：「關於我」的草稿驗證，以及在呼叫端交易內寫入公開資料。 */
export { parseAboutDraft, parsePublishableAbout, type AboutDraft } from "./application/about-draft";
export { writeAbout } from "./infrastructure/prisma/write-about";
