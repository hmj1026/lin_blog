import type { ContactProps } from "@/components/templates/contact";
import { visibleSocialLinks } from "@/lib/frontend/social-links";
import { PageHeader } from "../page-header";
import { ContactForm } from "./contact-loader";

export function V9Contact({ title, description, headerImage, email, settings, form, typeParam, serviceParam }: ContactProps) {
  const socials = visibleSocialLinks(settings);
  return (
    <article data-flush-bottom>
      <PageHeader title={title === "合作聯絡" ? "合作邀約" : title} description={description}
        placement="contact-header" image={headerImage} />
      <div className="v9-section v9-contact">
        {form.available && <ContactForm types={form.types} services={form.services} typeParam={typeParam} serviceParam={serviceParam} />}
        {(email || socials.length > 0) && (
          <section>
            {form.available && <h2>其他聯絡方式</h2>}
            <div className="v9-links">
              {email && <a href={`mailto:${email}`}>{email}</a>}
              {socials.map(({ name, href }) => <a key={name} href={href} target="_blank" rel="noopener noreferrer">{name}</a>)}
            </div>
          </section>
        )}
      </div>
    </article>
  );
}
