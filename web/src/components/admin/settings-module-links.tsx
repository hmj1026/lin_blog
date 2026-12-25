import Link from "next/link";

type ModuleLink = { href: string; label: string; detail: string; permission?: string };

const LINKS: ModuleLink[] = [
  { href: "/admin/appearance", label: "外觀與首頁", detail: "版型、導覽開關（含案例頁開關）、首頁區塊與經典版專用文案" },
  { href: "/admin/about", label: "關於我", detail: "頁面標題與內容" },
  { href: "/admin/inquiries/settings", label: "合作聯絡的表單設定", detail: "聯絡頁的發布、標題與說明" },
  { href: "/admin/subscribers", label: "電子報", detail: "訂閱區塊的開關、標題、說明與確認信提示", permission: "subscribers:view" },
  { href: "/admin/cases", label: "實戰案例", detail: "案例與產業", permission: "posts:write" },
];

/** 不屬於全站共用的設定在各自的模組；這裡只提供入口。 */
export function SettingsModuleLinks({ permissions }: { permissions: string[] }) {
  return (
    <section aria-labelledby="module-links-heading" className="space-y-3 admin-card p-6">
      <h2 id="module-links-heading" className="font-semibold text-primary">其他設定的位置</h2>
      <ul className="space-y-1 text-sm text-primary">
        {LINKS.filter(({ permission }) => !permission || permissions.includes(permission)).map(({ href, label, detail }) => (
          <li key={href} className="flex min-h-11 flex-wrap items-center gap-2">
            <Link href={href as Parameters<typeof Link>[0]["href"]} className="underline underline-offset-4">{label}</Link>
            <span className="text-base-300">{detail}</span>
          </li>
        ))}
        <li className="flex min-h-11 flex-wrap items-center gap-2">
          <a href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-4">隱私權政策（開新分頁）</a>
          <span className="text-base-300">網址固定為 /privacy，不提供修改</span>
        </li>
      </ul>
    </section>
  );
}
