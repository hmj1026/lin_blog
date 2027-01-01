import { Button } from "@/components/ui/button";
import { toolPath } from "@/lib/utils/url";
import type { ToolPublishProblem } from "@/modules/tools/client";
import { AdminFeedback } from "../admin-feedback";
import { focus, problemId } from "./field";

function ProblemList({ problems }: { problems: ToolPublishProblem[] }) {
  if (!problems.length) return null;
  // 欄位以第一個說明作為描述，同一欄位只有一個 id
  const first = new Map(problems.map((problem, index) => [problem.field, index]).reverse() as [string, number][]);
  return (
    <div role="alert" className="admin-card space-y-1 p-4">
      <p>請先處理以下問題：</p>
      <ul>
        {problems.map((problem, index) => (
          <li key={`${problem.field}-${index}`} id={first.get(problem.field) === index ? problemId(problem.field) : undefined}>
            <a href={`#tool-${problem.field}`} className="inline-flex min-h-11 items-center underline"
              onClick={(event) => {
                event.preventDefault();
                focus(problem.field);
              }}>
              {problem.message}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ToolActions({ problems, notice, error, publicSlug, canDelete, busy, canUnpublish,
  reload, unpublish, deleteTool }: {
  problems: ToolPublishProblem[];
  notice: string | null;
  error: string | null;
  /** 已上架時的公開代稱；未上架為 null。 */
  publicSlug: string | null;
  canDelete: boolean;
  busy: boolean;
  /** 有尚未儲存的輸入時不可下架，避免下架後遺失。 */
  canUnpublish: boolean;
  reload: () => void;
  unpublish: () => void;
  deleteTool: () => void;
}) {
  return (
    <>
      <ProblemList problems={problems} />
      {notice && (
        <>
          <AdminFeedback tone="info" message={notice} />
          <Button type="button" variant="secondary" onClick={reload}>重新載入</Button>
        </>
      )}
      {error && <AdminFeedback tone="error" message={error} />}
      <div className="flex flex-wrap gap-2">
        {publicSlug !== null && (
          <Button type="button" variant="secondary" disabled={busy || !canUnpublish} onClick={unpublish}>下架</Button>
        )}
        {canDelete && (
          <Button type="button" variant="secondary" disabled={busy} onClick={deleteTool}>刪除</Button>
        )}
        {publicSlug !== null && (
          <a className="inline-flex min-h-11 items-center px-3 underline" href={toolPath(publicSlug)} target="_blank"
            rel="noreferrer">
            前台查看
          </a>
        )}
      </div>
    </>
  );
}
