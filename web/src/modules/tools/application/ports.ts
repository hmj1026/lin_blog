import type { Tool } from "../domain/tool";

type ToolRow = {
  id: string; slug: string; kind: string; calculatorKey: string | null; published: boolean;
  content: unknown; publishedAt: Date | null; createdAt: Date; updatedAt: Date; deletedAt: Date | null;
};
type ToolDraft = {
  toolId: string; content: unknown; revision: number; baseRevision: number; restored: boolean;
  editorId: string | null; editorName: string | null; updatedAt: Date;
};
type AdminTool = ToolRow & { hasPendingChanges: boolean };
type AdminToolDetail = AdminTool & { draft: { toolId: string } | null };
type SavedTool = ToolDraft | { content: Tool; revision: number; baseRevision: number; restored: boolean; editorName: string | null; updatedAt: Date };

export interface ToolRepository {
  create(input: unknown, calculator: boolean): Promise<ToolRow>;
  listAdmin(): Promise<AdminTool[]>;
  getAdmin(id: string): Promise<AdminToolDetail | null>;
  get(id: string): Promise<ToolDraft | null>;
  publicRevision(id: string): Promise<number>;
  save(id: string, input: { content: unknown; revision: number; publicRevision?: number }, actorId: string | null): Promise<SavedTool>;
  discard(id: string, input: { revision: number }): Promise<void>;
  publish(id: string, input: { revision: number; confirm?: number; publicRevision?: number }, actorId: string | null): Promise<{ publicRevision: number }>;
  unpublish(id: string, actorId: string | null): Promise<{ slug: string }>;
  remove(id: string): Promise<void>;
  restore(id: string, payload: { slug: string; content: unknown }, options: { revision: number; replace: boolean; editorId: string | null }): Promise<void>;
}
