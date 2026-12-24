import Link from "next/link";
import { taxonomyTabs } from "@/lib/admin-navigation";

/** 分類與標籤的頁面切換；只列出有權限的頁面，只剩一頁時不顯示。 */
export function TaxonomyTabs({ current, permissions }: { current: string; permissions: string[] }) {
  const tabs = taxonomyTabs(permissions);
  if (tabs.length < 2) return null;
  return (
    <nav aria-label="分類與標籤" className="flex gap-1 border-b border-line">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href as never}
          aria-current={tab.href === current ? "page" : undefined}
          className={`inline-flex min-h-11 items-center border-b-2 px-4 text-sm font-semibold ${
            tab.href === current ? "border-brand text-purple" : "border-transparent text-base-300 hover:text-primary"
          }`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
