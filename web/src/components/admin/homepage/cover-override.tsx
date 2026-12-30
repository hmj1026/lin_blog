import type { HomeSection } from "@/modules/site-appearance/client";
import { SectionImage } from "./section-image";

type Cover = HomeSection["coverOverrides"][number];

/** 一篇精選文章在首頁改用的封面；換圖時清空替代文字，與區塊圖片相同。 */
export function CoverOverride({ name, cover, onChange }: {
  name: string; cover: Omit<Cover, "postId">; onChange: (cover: Omit<Cover, "postId">) => void;
}) {
  const label = `${name}專用封面`;
  const { image, imageAlt } = cover;
  const missingAlt = Boolean(image) && !imageAlt.trim();

  return (
    <fieldset className="w-full space-y-2 border-l-2 border-line pl-3">
      <legend>首頁專用封面（選填，不影響文章封面）</legend>
      <SectionImage name={label} value={image}
        onChange={(next, change) => onChange({ image: next, imageAlt: change?.sameImage ? imageAlt : "" })}
        onPick={({ src, alt }) => onChange({ image: src, imageAlt: alt })} />
      {image && (
        <label>替代文字
          <input aria-label={`${label}替代文字`} required pattern=".*\S.*" aria-invalid={missingAlt} maxLength={120} value={imageAlt}
            onChange={(e) => onChange({ image, imageAlt: e.target.value })} />
        </label>
      )}
      {missingAlt && <p role="alert" className="text-danger">使用專用封面時，替代文字必填</p>}
    </fieldset>
  );
}
