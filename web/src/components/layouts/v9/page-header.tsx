import type { Placement } from "@/modules/site-appearance/client";
import { LayoutImage } from "./parts";

type Props = {
  title: string;
  /** 標題上方的小字，例如案例的產業。 */
  eyebrow?: string;
  description?: string;
  placement?: "blog-header" | "cases-header" | "contact-header" | "services-header" | "tools-header";
  image?: Placement;
};

/** 沿用首頁主視覺的漸層與文字安全範圍，手機改為照片在上。 */
export function PageHeader({ title, eyebrow, description, placement, image }: Props) {
  return (
    <div className={image?.image ? "v9-page-head v9-hero is-pic" : "v9-page-head"}>
      {image?.image && <LayoutImage image={image} placement={placement} sizes="100vw" priority />}
      <div className="v9-copy">
        {eyebrow && <span className="v9-tag">{eyebrow}</span>}
        <h1>{title}</h1>
        {description && <p className="v9-text">{description}</p>}
      </div>
    </div>
  );
}
