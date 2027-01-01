import Link from "next/link";
import { ContentImage } from "@/components/content-image";
import { HomeCaseText } from "@/components/home-case-text";
import { mobileFrame } from "@/components/mobile-frame";
import { buttonStyles } from "@/components/ui/button-styles";
import type { FeaturedCaseView } from "@/lib/server/storefront";
import { serviceAnchor, serviceInquiryPath } from "@/lib/utils/url";
import type { ServicesView } from "@/modules/site-pages/client";

export type ServicesProps = {
  page: ServicesView;
  /** 沒有可公開的案例時為 null，整個區塊不輸出。 */
  featuredCase: FeaturedCaseView | null;
  /** 合作聯絡頁公開且有啟用中的接案類型時才顯示詢問連結。 */
  contactOpen: boolean;
  /** 版面圖片；共用範本不使用。 */
  placements?: Partial<Record<string, import("@/modules/site-appearance/client").Placement>>;
};

const HEADING = "text-balance font-display text-2xl leading-tight text-primary dark:text-amber-100 sm:text-3xl";
const CARD = "rounded-2xl border border-line bg-white shadow-card dark:bg-base-100";

function Concerns({ concerns }: Pick<ServicesView, "concerns">) {
  if (concerns.length === 0) return null;
  return (
    <section aria-labelledby="services-concerns" className="section-shell space-y-5">
      <h2 id="services-concerns" className={HEADING}>你現在卡在哪裡？</h2>
      <ul className="grid gap-4 md:grid-cols-3">
        {concerns.map(({ text, serviceId, serviceName }, index) => (
          <li key={index} className="min-w-0">
            {/* 頁內錨點，不需要 JavaScript */}
            <a href={`#${serviceAnchor(serviceId)}`} className={`flex h-full flex-col gap-3 p-5 hover:border-primary ${CARD}`}>
              <span className="break-words font-semibold text-primary">{text}</span>
              <span className="mt-auto break-words text-sm text-base-300 underline underline-offset-4">先看「{serviceName}」</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Services({ services, contactOpen }: Pick<ServicesView, "services"> & Pick<ServicesProps, "contactOpen">) {
  if (services.length === 0) return null;
  return (
    <section aria-labelledby="services-list" className="section-shell space-y-5">
      <h2 id="services-list" className={HEADING}>服務項目</h2>
      <div className="grid gap-5 md:grid-cols-2">
        {services.map(({ id, name, summary, items }) => (
          // 頁首固定在上方，捲動到錨點時保留它的高度
          <article key={id} id={serviceAnchor(id)} aria-labelledby={`${serviceAnchor(id)}-name`} className={`flex min-w-0 scroll-mt-28 flex-col gap-4 p-6 ${CARD}`}>
            <h3 id={`${serviceAnchor(id)}-name`} className="break-words font-display text-xl text-primary dark:text-amber-100">{name}</h3>
            <p className="break-words">{summary}</p>
            <ul className="list-disc space-y-1 break-words pl-5">
              {items.map((item, index) => <li key={index}>{item}</li>)}
            </ul>
            {contactOpen && (
              <Link href={serviceInquiryPath(id)} aria-label={`詢問這項服務：${name}`}
                className={`mt-auto min-h-11 self-start ${buttonStyles({ variant: "primary" })}`}>
                詢問這項服務
              </Link>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function FeaturedCase({ item }: { item: FeaturedCaseView }) {
  return (
    <section aria-labelledby="services-case" className="section-shell space-y-5">
      <h2 id="services-case" className={HEADING}>精選案例</h2>
      <Link href={item.href as never} className={`group grid gap-6 p-6 ${item.image ? "md:grid-cols-2" : ""} ${CARD}`}>
        {item.image && (
          <span {...mobileFrame(item.imageMobile)} className="relative block aspect-video overflow-hidden rounded-xl bg-base-50 dark:bg-base-200">
            <ContentImage src={item.image} mobile={item.imageMobile} alt={item.imageAlt} fill className="object-contain" sizes="(max-width: 768px) 100vw, 50vw" />
          </span>
        )}
        <HomeCaseText item={item} titleClass="font-display text-xl" />
      </Link>
    </section>
  );
}

function Steps({ steps }: Pick<ServicesView, "steps">) {
  if (steps.length === 0) return null;
  return (
    <section aria-labelledby="services-steps" className="section-shell space-y-5">
      <h2 id="services-steps" className={HEADING}>合作流程</h2>
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {steps.map(({ title, description }, index) => (
          <li key={index} className={`flex min-w-0 gap-4 p-5 ${CARD}`}>
            <span aria-hidden="true" className="font-display text-2xl text-base-300">{index + 1}</span>
            <span className="min-w-0 space-y-1 break-words">
              <span className="block font-semibold text-primary">{title}</span>
              {description && <span className="block text-sm">{description}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 服務項目頁；只呈現傳入的資料，由路由決定能否公開。 */
export function ServicesTemplate({ page, featuredCase, contactOpen }: ServicesProps) {
  return (
    <article className="space-y-14" data-testid="services-page">
      <header className="bg-white/70 dark:bg-[#2a2320]/60">
        <div className="section-shell space-y-4 py-12">
          <h1 className="text-balance break-words font-display text-4xl leading-tight text-primary dark:text-amber-100">{page.title}</h1>
          {page.intro && <p className="max-w-3xl whitespace-pre-line break-words text-lg">{page.intro}</p>}
        </div>
      </header>
      <Concerns concerns={page.concerns} />
      <Services services={page.services} contactOpen={contactOpen} />
      {featuredCase && <FeaturedCase item={featuredCase} />}
      <Steps steps={page.steps} />
    </article>
  );
}
