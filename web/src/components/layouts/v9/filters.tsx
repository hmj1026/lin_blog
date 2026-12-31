import Link from "next/link";

type Filter = { name: string; href: string; active: boolean };

export function Filters({ label, items }: { label: string; items: Filter[] }) {
  return (
    <nav aria-label={label} className="v9-filters">
      {items.map(({ name, href, active }) => (
        <Link key={href} href={href as never} aria-current={active ? "page" : undefined}
          className={active ? "v9-btn is-main" : "v9-btn"}>{name}</Link>
      ))}
    </nav>
  );
}
