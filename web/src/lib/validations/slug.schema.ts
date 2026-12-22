import { z } from "zod";
import { slugError } from "../../../scripts/slug-format";

/** 正式映像的唯讀腳本與應用程式共用同一份檢查。 */
function slugSchemaFor(post: boolean) {
  return z.string().superRefine((slug, ctx) => {
    const message = slugError(slug, post);
    if (message) ctx.addIssue({ code: "custom", message });
  });
}

export const slugSchema = slugSchemaFor(false);
export const postSlugSchema = slugSchemaFor(true);
export { slugError };
