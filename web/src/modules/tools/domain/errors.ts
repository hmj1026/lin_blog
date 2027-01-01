import { ApiException } from "@/lib/errors";
import type { ToolPublishProblem } from "./publish-check";

export class ToolPublishError extends ApiException {
  constructor(readonly problems: ToolPublishProblem[]) {
    super("工具尚未符合上架條件", 400);
  }
}

export class ToolValidationError extends ApiException {
  constructor(readonly field: string, message: string, status = 400, code?: string) {
    super(message, status, code);
  }
}
