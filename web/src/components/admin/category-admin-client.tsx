"use client";

import { TaxonomyAdminClient, type TaxonomyConfig, type TaxonomyRow } from "@/components/admin/taxonomy-admin-client";
import { publicCategoryPath } from "@/lib/utils/url";
import type { CategoryPurpose } from "@/modules/posts";

const purposeLabels = { PROFESSIONAL: "專業", LIFE: "生活", HIDDEN: "隱藏" };

/** 新增與編輯分類共用相同的用途選項。 */
function PurposeSelect({ label, value, onChange }: {
  label: string; value: CategoryPurpose; onChange: (purpose: CategoryPurpose) => void;
}) {
  return (
    <select aria-label={label} className="admin-input"
      value={value} onChange={event => onChange(event.target.value as CategoryPurpose)}>
      {Object.entries(purposeLabels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
  );
}

type Draft = {
  purpose: CategoryPurpose;
  slug: string;
  name: string;
  showInNav: boolean;
  navOrder: number;
};
type Row = TaxonomyRow<Draft>;

const config: TaxonomyConfig<Draft> = {
  resource: "category",
  label: "分類",
  apiPath: "/api/categories",
  examples: { slug: "策略", name: "策略" },
  empty: { purpose: "PROFESSIONAL", slug: "", name: "", showInNav: false, navOrder: 0 },
  values: ({ purpose, slug, name, showInNav, navOrder }) => ({ purpose, slug, name, showInNav, navOrder }),
  publicPath: publicCategoryPath,
  checkUsage: true,
  hidden: {
    matches: (row) => row.purpose === "HIDDEN",
    notice: "隱藏分類不對訪客顯示，分類網址與舊網址回應 404；其中的文章仍可閱讀。",
  },
  deleteNotice: "刪除分類不會刪除文章，之後可從垃圾桶復原。",
  deletedMessage: (name, affectedPosts) => `已刪除「${name}」，${affectedPosts} 篇文章仍會保留。`,
  mergeWarning: (source, target) => source.purpose !== target.purpose
    ? `合併後文章會改為目標分類的用途（${purposeLabels[target.purpose]}）。` : "",
  mergeFields: (undo) => ({ showInNav: undo?.showInNav ?? false }),
  help: "生活分類的文章列在「/life」與編輯風首頁的「生活靈感」，不列在文章總覽。隱藏分類不對訪客顯示，其中的文章仍可閱讀。",
  createField: (draft, change) => (
    <label className="grid gap-1 text-sm font-semibold text-primary">
      首頁用途
      <PurposeSelect label="新分類首頁用途" value={draft.purpose} onChange={(purpose) => change({ purpose })} />
    </label>
  ),
  navOrder: (row) => row.navOrder,
  columns: [
    {
      header: "顯示",
      render: (row, change) => (
        <input type="checkbox" aria-label={`${row.name} 顯示於導覽`} className="h-4 w-4 accent-primary"
          checked={row.showInNav} onChange={(event) => change({ showInNav: event.target.checked })} />
      ),
    },
    "name",
    {
      header: "排序",
      render: (row, change) => (
        <input type="number" aria-label={`${row.name} 導覽排序`} className="w-20 admin-input md:max-lg:w-18"
          value={row.navOrder} onChange={(event) => {
            const value = Number(event.target.value);
            change({ navOrder: Number.isFinite(value) ? value : 0 });
          }} />
      ),
    },
    {
      header: "首頁用途",
      render: (row, change, saved, showTrash) => showTrash ? purposeLabels[saved.purpose] : (
        <PurposeSelect label={`${row.name} 首頁用途`} value={row.purpose} onChange={(purpose) => change({ purpose })} />
      ),
    },
  ],
};

export function CategoryAdminClient({ initialCategories }: { initialCategories: Row[] }) {
  return <TaxonomyAdminClient initialRows={initialCategories} config={config} />;
}
