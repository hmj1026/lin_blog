import type { Prisma } from "@prisma/client";
import { servicesPageSchema, type ServicesPage } from "../../domain/services-page";

export const SERVICES_KEY = "services";

/** 讀出公開的服務項目頁；尚未發布過時回傳 null。 */
export async function readServicesPage(client: Prisma.TransactionClient): Promise<ServicesPage | null> {
  const row = await client.sitePage.findUnique({ where: { key: SERVICES_KEY } });
  if (!row) return null;
  const { title, seoTitle, seoDescription, ogImage, published, data } = row;
  return servicesPageSchema.parse({
    ...data as object, title: title ?? "", seoTitle: seoTitle ?? "", seoDescription: seoDescription ?? "", ogImage: ogImage ?? "", published,
  });
}

/** 與其他頁面共通的欄位存在同名欄位，其餘放進 data。 */
export function toServicesRow({ title, seoTitle, seoDescription, ogImage, published, ...data }: ServicesPage) {
  return { title: title || null, seoTitle: seoTitle || null, seoDescription: seoDescription || null, ogImage: ogImage || null, published, data };
}
