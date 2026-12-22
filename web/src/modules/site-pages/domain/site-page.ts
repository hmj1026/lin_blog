import { z } from "zod";
import { text, flag } from "@/lib/validations/fields";

export const sitePageSchema = z.object({
  title: text.nullable().default(null),
  content: text.nullable().default(null),
  allowRawHtml: flag.default(false),
  showRawHtmlToc: flag.default(false),
  seoTitle: text.nullable().default(null),
  seoDescription: text.nullable().default(null),
  published: flag.default(false),
});

export type SitePageRecord = z.infer<typeof sitePageSchema>;
