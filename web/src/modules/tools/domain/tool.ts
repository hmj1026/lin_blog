import type { ToolContent } from "./content";
export const TOOL_KINDS = ["CHECKLIST", "PROMPTS", "ARTICLE", "DOWNLOAD", "CALCULATOR"] as const;
export type ToolKind = typeof TOOL_KINDS[number];
export type EditableToolKind = Exclude<ToolKind, "CALCULATOR">;
export type Tool = ToolContent & { slug: string };
