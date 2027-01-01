"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { StatusBadge } from "@/components/admin/status-badge";
import { Button } from "@/components/ui/button";
import { buttonStyles } from "@/components/ui/button-styles";
import { Input } from "@/components/ui/input";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { SLUG_HINT, type EditableToolKind, type ToolKind } from "@/modules/tools/client";

const kinds: Record<ToolKind, string> = {
  CHECKLIST: "檢查清單",
  PROMPTS: "指令庫",
  ARTICLE: "圖文說明",
  DOWNLOAD: "下載模板",
  CALCULATOR: "互動工具",
};
/** 後台可新增的類型與各自的空白內容。 */
const blankContent: Record<EditableToolKind, object> = {
  CHECKLIST: { items: [] },
  PROMPTS: { prompts: [] },
  ARTICLE: { html: "" },
  DOWNLOAD: { text: "", url: "" },
};

export type ToolListItem = {
  id: string;
  kind: string;
  name: string;
  summary: string;
  detail: string;
  published: boolean;
  hasPendingChanges: boolean;
};

function CreateTool({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<EditableToolKind | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!kind || pending) return;
    setPending(true);
    setError("");
    const content = {
      name, summary: "", whenToUse: "", next: { type: "none" }, seoTitle: "", seoDescription: "", ogImage: "",
      ...blankContent[kind],
    };
    try {
      const response = await fetch("/api/tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, calculatorKey: null, slug, content }),
      });
      const result = await parseApiResponse<{ id: string }>(response);
      // 成功時維持送出中：換頁完成前不可再送一次
      if (isApiSuccess(response, result)) return router.push(`/admin/tools/${result.data.id}` as never);
      setError(getApiErrorMessage(result, "建立工具失敗"));
    } catch (cause) {
      setError(requestErrorMessage(cause, "建立工具失敗，請稍後再試"));
    }
    setPending(false);
  }

  return (
    <section className="admin-card space-y-4 p-4" aria-label="新增工具">
      <h2 className="text-lg font-semibold">新增工具</h2>
      <p>請先選擇類型。互動工具由工程師製作。</p>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(blankContent) as EditableToolKind[]).map((value) => (
          <Button key={value} type="button" variant={kind === value ? "primary" : "secondary"}
            aria-pressed={kind === value} onClick={() => setKind(value)}>
            {kinds[value]}
          </Button>
        ))}
      </div>
      {kind && (
        <form onSubmit={create} className="max-w-xl space-y-4">
          <label className="block space-y-1">
            <span>名稱</span>
            <Input className="text-base" value={name} onChange={(event) => setName(event.target.value)}
              maxLength={80} required />
          </label>
          <label className="block space-y-1">
            <span>英文代稱</span>
            <Input className="text-base" value={slug} onChange={(event) => setSlug(event.target.value)}
              maxLength={80} required pattern="[a-z0-9]+(-[a-z0-9]+)*" title="只能使用小寫英數字與連字號" />
          </label>
          <p className="text-sm text-base-300">代稱是{SLUG_HINT}。</p>
          {error && <AdminFeedback tone="error" message={error} />}
          <Button type="submit" disabled={pending}>建立工具</Button>
        </form>
      )}
      <Button type="button" variant="secondary" onClick={onCancel}>取消</Button>
    </section>
  );
}

function ToolRow({ tool }: { tool: ToolListItem }) {
  const status = !tool.published ? { label: "未上架", tone: "neutral" as const }
    : tool.hasPendingChanges ? { label: "有未發布的變更", tone: "warning" as const }
    : { label: "已上架", tone: "success" as const };
  return (
    <li className={"admin-card grid min-w-0 gap-3 p-4 " +
      "md:grid-cols-[minmax(0,2fr)_6rem_minmax(0,2fr)_9rem_auto] md:items-center"}>
      <div className="min-w-0 break-words">
        <p className="font-semibold">{tool.name}</p>
        <p className="text-sm text-base-300">{tool.summary}</p>
      </div>
      <span>{kinds[tool.kind as ToolKind] ?? tool.kind}</span>
      <span className="min-w-0 break-all text-sm">{tool.detail}</span>
      <span><StatusBadge tone={status.tone}>{status.label}</StatusBadge></span>
      <Link className={buttonStyles({ variant: "secondary", size: "sm", className: "min-h-11 justify-self-start" })}
        href={`/admin/tools/${tool.id}` as never} aria-label={`編輯${tool.name}`}>
        編輯
      </Link>
    </li>
  );
}

export function ToolsList({ tools }: { tools: ToolListItem[] }) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="行銷工具箱"
        actions={<Button type="button" className="min-h-11" onClick={() => setCreating(true)}>新增工具</Button>}
      />
      {creating && <CreateTool onCancel={() => setCreating(false)} />}
      {tools.length === 0
        ? <p>目前沒有工具。</p>
        : <ul className="space-y-3">{tools.map((tool) => <ToolRow key={tool.id} tool={tool} />)}</ul>}
    </div>
  );
}
