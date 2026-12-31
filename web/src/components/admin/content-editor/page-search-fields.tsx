import { Field } from "../post-form/field";

type SearchText = { seoTitle: string; seoDescription: string };

/** 換行與定位字元先換成空白：伺服器會拒絕，搜尋結果也只顯示單行。 */
const singleLine = (value: string) => value.replace(/\p{Cc}+/gu, " ");

/** 固定頁面的搜尋顯示文字。 */
export function PageSearchFields({ idPrefix, value, limits, descriptionPlaceholder, onChange }: {
  idPrefix: string;
  value: SearchText;
  /** 字數上限；沒有上限時不傳。 */
  limits?: Record<keyof SearchText, number>;
  descriptionPlaceholder?: string;
  onChange: (value: Partial<SearchText>) => void;
}) {
  return (
    <>
      <Field label="SEO 標題" htmlFor={`${idPrefix}-seo-title`}>
        <input id={`${idPrefix}-seo-title`} className="w-full admin-input" value={value.seoTitle}
          maxLength={limits?.seoTitle} placeholder="留空時使用頁面標題"
          onChange={(event) => onChange({ seoTitle: singleLine(event.target.value) })} />
      </Field>
      <Field label="SEO 說明" htmlFor={`${idPrefix}-seo-description`}>
        <textarea id={`${idPrefix}-seo-description`} className="w-full admin-input" rows={3} value={value.seoDescription}
          maxLength={limits?.seoDescription} placeholder={descriptionPlaceholder}
          onChange={(event) => onChange({ seoDescription: singleLine(event.target.value) })} />
      </Field>
    </>
  );
}
