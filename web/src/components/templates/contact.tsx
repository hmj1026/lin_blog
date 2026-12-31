import type { ComponentProps } from "react";
import { ContactForm } from "@/components/contact/contact-form";
import { SocialLinks } from "@/components/social-links";

export type ContactProps = {
  headerImage?: import("@/modules/site-appearance/client").Placement;
  title: string;
  description: string | undefined;
  email: string | undefined;
  settings: ComponentProps<typeof SocialLinks>["settings"];
  /** 表單無法收件時只顯示其他聯絡方式。 */
  form: Pick<ComponentProps<typeof ContactForm>, "types" | "services"> & { available: boolean };
  /** 網址帶入的預選類型與服務。 */
  typeParam: string | null;
  serviceParam: string | null;
};

export function ContactTemplate({ title, description, email, settings, form, typeParam, serviceParam }: ContactProps) {
  const contacts = (
    <>
      {email && <a className="block break-all underline" href={`mailto:${email}`}>{email}</a>}
      <SocialLinks settings={settings} />
    </>
  );
  return (
    <article className="section-shell space-y-6 py-12">
      <h1 className="font-display text-4xl text-primary dark:text-amber-100">{title}</h1>
      {description && <p className="whitespace-pre-line">{description}</p>}
      {form.available ? (
        <>
          <div className="max-w-2xl">
            <ContactForm types={form.types} services={form.services} typeParam={typeParam}
              serviceParam={serviceParam} />
          </div>
          <section className="space-y-3" aria-labelledby="other-contacts">
            <h2 id="other-contacts" className="font-display text-xl text-primary dark:text-amber-100">其他聯絡方式</h2>
            {contacts}
          </section>
        </>
      ) : contacts}
    </article>
  );
}
