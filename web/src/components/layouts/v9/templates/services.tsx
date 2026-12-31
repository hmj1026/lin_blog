import Link from "next/link";
import type { ServicesProps } from "@/components/templates/services-template";
import { serviceAnchor, serviceInquiryPath } from "@/lib/utils/url";
import { CaseCard } from "../case-card";
import { PageHeader } from "../page-header";
import { LayoutImage } from "../parts";

/** V9 的服務項目頁：困擾連到對應服務，有圖的服務左右交錯。 */
export function V9Services({ page, featuredCase, contactOpen, placements }: ServicesProps) {
  return (
    <article data-testid="services-page" data-flush-bottom>
      <PageHeader title={page.title} description={page.intro} placement="services-header" image={placements?.["services-header"]} />

      {page.concerns.length > 0 && (
        <section aria-labelledby="services-concerns" className="v9-section is-mist v9-concerns-band">
          <div className="v9-head"><h2 id="services-concerns">你現在卡在哪裡？</h2></div>
          <ul className="v9-concerns">
            {page.concerns.map(({ text, serviceId, serviceName }, index) => (
              <li key={index}>
                {/* 頁內錨點，不需要 JavaScript */}
                <a href={`#${serviceAnchor(serviceId)}`}><span>{text}</span><small>先看「{serviceName}」</small></a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {page.services.length > 0 && (
        <div>
          <h2 className="sr-only">服務項目</h2>
          {page.services.map(({ id, name, summary, items }, index) => {
            const image = placements?.[`service:${id}`];
            const anchor = serviceAnchor(id);
            return (
              <section key={id} id={anchor} aria-labelledby={`${anchor}-name`}
                className={["v9-svc", image?.image && "is-pic", index % 2 === 1 && "is-flip"].filter(Boolean).join(" ")}>
                {image?.image && <LayoutImage image={image} placement={`service:${id}`} sizes="(max-width: 640px) 100vw, 50vw" />}
                <div>
                  <h3 id={`${anchor}-name`}>{name}</h3>
                  <p className="v9-text">{summary}</p>
                  <ul>{items.map((item, position) => <li key={position}>{item}</li>)}</ul>
                  {contactOpen && (
                    <Link href={serviceInquiryPath(id)} aria-label={`詢問這項服務：${name}`} className="v9-btn">詢問這項服務</Link>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {featuredCase && (
        <section aria-labelledby="services-case" className="v9-section">
          <div className="v9-head"><h2 id="services-case">精選案例</h2></div>
          <CaseCard item={featuredCase} priority={false} />
        </section>
      )}

      {page.steps.length > 0 && (
        <section aria-labelledby="services-steps" className="v9-section is-mist v9-steps-band">
          <div className="v9-head"><h2 id="services-steps">合作流程</h2></div>
          <ol className="v9-steps">
            {page.steps.map(({ title, description }, index) => (
              <li key={index}><strong>{title}</strong>{description && <span>{description}</span>}</li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}
