type ToolRow = {
  id: string; slug: string; kind: string; calculatorKey: string | null; published: boolean;
  content: unknown; publishedAt: Date | null; createdAt: Date; updatedAt: Date; deletedAt: Date | null;
};
type ToolDraft = {
  toolId: string; content: unknown; revision: number; baseRevision: number; restored: boolean;
  editorId: string | null; editorName: string | null; updatedAt: Date;
};
/** `slug` 與 `content` 在有草稿時取草稿；`publicSlug` 是公開資料中的代稱。 */
type AdminTool = ToolRow & { publicSlug: string; hasPendingChanges: boolean };

export interface ToolRepository {
  create(input: unknown, calculator: boolean): Promise<ToolRow>;
  listAdmin(): Promise<AdminTool[]>;
  getAdmin(id: string): Promise<AdminTool | null>;
  get(id: string): Promise<ToolDraft | null>;
  publicRevision(id: string): Promise<number>;
  save(id: string, input: { content: unknown; revision: number; publicRevision?: number }, actorId: string | null): Promise<ToolDraft>;
  discard(id: string, input: { revision: number }): Promise<void>;
  publish(id: string, input: { revision: number; confirm?: number; publicRevision?: number; published?: boolean }, actorId: string | null): Promise<{ publicRevision: number }>;
  unpublish(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  restore(id: string, payload: { slug: string; content: unknown }, options: { revision: number; replace: boolean; editorId: string | null }): Promise<void>;
}
