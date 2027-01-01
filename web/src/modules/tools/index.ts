import "server-only";
import { createToolDraftUseCases, createToolsUseCases } from "./application/use-cases";
import { toolRepositoryPrisma } from "./infrastructure/prisma/tool.repository.prisma";
import { toolQueriesPrisma } from "./infrastructure/prisma/tool-queries.prisma";
import { toolName } from "./domain/describe";

export const toolsUseCases = createToolsUseCases(toolRepositoryPrisma);
export const toolDraftUseCases = createToolDraftUseCases(toolRepositoryPrisma);
export { toolQueriesPrisma as toolPublicQueries };

/**
 * 首頁挑選器與變更紀錄顯示的工具名稱。後台清單帶的是草稿內容，上架工具改取公開中的名稱；
 * 沒有文章權限時不透露未上架工具的名稱。
 */
export async function listToolNames(canReadUnpublished: boolean) {
  const [tools, live] = await Promise.all([toolsUseCases.listAdmin(), toolQueriesPrisma.list()]);
  const liveNames = new Map(live.map(({ id, content }) => [id, toolName(content)]));
  return tools.map(({ id, published, content }) => {
    const name = published ? liveNames.get(id) : canReadUnpublished ? toolName(content) : undefined;
    return { id, published, name: name ?? "未公開的工具" };
  });
}

export { ToolPublishError, ToolValidationError } from "./domain/errors";
export type { ToolPublishProblem } from "./domain/publish-check";
export { describeToolContent } from "./domain/describe";
