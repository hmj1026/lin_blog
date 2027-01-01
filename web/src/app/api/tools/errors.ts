import { jsonError } from "@/lib/api-utils";
import { publicContentChangedErrors } from "@/lib/server/public-content-changed";
import { ToolPublishError, ToolValidationError } from "@/modules/tools";

export const toolErrors = {
  map(error: unknown) {
    if (error instanceof ToolValidationError) {
      return jsonError(error.message, error.status, undefined, error.code, { field: error.field });
    }
    if (error instanceof ToolPublishError) {
      return jsonError(error.message, error.status, undefined, undefined, { problems: error.problems });
    }
    return publicContentChangedErrors.map(error);
  },
};
