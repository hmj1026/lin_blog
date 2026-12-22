import "server-only";

/** 供其他模組在自己的交易中確認沒有進行中的寄送；`index.ts` 依賴 site-settings，由此匯出可避免循環。 */
export { assertNoActiveDelivery } from "./infrastructure/prisma/delivery-locks";
