import { Field } from "@/components/admin/post-form/field";
import { ABOUT_SEO_LIMITS } from "@/modules/site-settings/client";

export type AboutSeo = { seoTitle: string; seoDescription: string; hideTitle: boolean };

/** 伺服器拒絕控制字元，貼上的換行與定位字元先換成空白。 */
const singleLine = (value: string) => value.replace(/\p{Cc}+/gu, " ");

/** 「關於我」的搜尋顯示文字與標題區開關。 */
export function AboutSeoFields({ value, onChange }: { value: AboutSeo; onChange: (value: AboutSeo) => void }) {
  return (
    <>
      <Field label="SEO 標題" htmlFor="about-seo-title">
        <input id="about-seo-title" className="w-full admin-input" value={value.seoTitle}
          maxLength={ABOUT_SEO_LIMITS.aboutSeoTitle} placeholder="留空時使用頁面標題"
          onChange={(e) => onChange({ ...value, seoTitle: singleLine(e.target.value) })} />
      </Field>
      <Field label="SEO 說明" htmlFor="about-seo-description">
        <textarea id="about-seo-description" className="w-full admin-input" rows={3} value={value.seoDescription}
          maxLength={ABOUT_SEO_LIMITS.aboutSeoDescription} placeholder="留空時使用站點描述"
          onChange={(e) => onChange({ ...value, seoDescription: singleLine(e.target.value) })} />
      </Field>
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" checked={value.hideTitle} aria-describedby="about-hide-title-hint"
          onChange={(e) => onChange({ ...value, hideTitle: e.target.checked })} />
        隱藏頁面標題區
      </label>
      <p id="about-hide-title-hint" className="text-sm text-base-300">
        畫面從內容開始；標題仍提供給搜尋引擎與螢幕閱讀器。
      </p>
    </>
  );
}
