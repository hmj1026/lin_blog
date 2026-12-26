"use client";

import { TaxonomyAdminClient, type TaxonomyConfig, type TaxonomyRow } from "@/components/admin/taxonomy-admin-client";
import { tagPath } from "@/lib/utils/url";

type Row = TaxonomyRow;

const config: TaxonomyConfig = {
  resource: "tag",
  label: "標籤",
  apiPath: "/api/tags",
  examples: { slug: "growth", name: "Growth" },
  empty: { slug: "", name: "" },
  values: ({ slug, name }) => ({ slug, name }),
  publicPath: ({ slug }) => tagPath(slug),
  deleteNotice: "既有文章不會被刪除，之後可從垃圾桶復原標籤與文章關聯。",
};

export function TagAdminClient({ initialTags }: { initialTags: Row[] }) {
  return <TaxonomyAdminClient initialRows={initialTags} config={config} />;
}
