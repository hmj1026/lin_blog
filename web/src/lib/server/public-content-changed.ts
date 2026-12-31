import "server-only";
import { jsonError } from "@/lib/api-utils";
import { PublicContentChanged } from "@/lib/errors";

/** 再次確認發布時須帶回目前的公開版本號。 */
export const publicContentChangedErrors = {
  map(error: unknown) {
    if (error instanceof PublicContentChanged) {
      return jsonError(error.message, error.status, { "X-Public-Revision": String(error.publicRevision) });
    }
  },
};
