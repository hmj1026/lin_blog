import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ContentImage } from "@/components/content-image";
import type { Placement } from "@/modules/site-appearance/client";

/** 站內連結用 Link，其餘（https、mailto）用一般連結。 */
export function SmartLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return href.startsWith("/")
    ? <Link href={href as never} className={className}>{children}</Link>
    : <a href={href} className={className}>{children}</a>;
}

/**
 * 填滿容器並依焦點裁切的圖片；沒有圖片時由呼叫端改用文字版面，不留空框。
 * placement 是後台的版面圖片位置，供草稿預覽捲動。
 */
export function LayoutImage({ image, placement, sizes, priority }: {
  image: Placement; placement?: string; sizes: string; priority?: boolean;
}) {
  const { x, y } = image.focus;
  return (
    <span className="v9-slot" data-placement={placement} style={{ "--v9-focus": `${x}% ${y}%` } as CSSProperties}>
      <ContentImage src={image.image} alt={image.alt} fill sizes={sizes} priority={priority} />
    </span>
  );
}

export function Actions({ links, mainFirst = false }: { links: Array<{ label: string; href: string }>; mainFirst?: boolean }) {
  if (!links.length) return null;
  return (
    <div className="v9-actions">
      {links.map(({ label, href }, index) => (
        <SmartLink key={label} href={href} className={`v9-btn ${mainFirst && index === 0 ? "is-main" : ""}`}>{label}</SmartLink>
      ))}
    </div>
  );
}
