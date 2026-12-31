import { notFound } from "next/navigation";
import { ContactForm } from "@/components/contact/contact-form";
import { SocialLinks } from "@/components/social-links";
import { inquiryQueries, siteSettingsQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";

/** 未發布時回傳 null；讀取失敗則拋錯，避免搜尋引擎把暫時故障當成頁面已移除。 */
async function getContact() {
  const settings = await siteSettingsQueries.getDefault();
  if (!settings?.showContact) return null;
  return {
    settings,
    title: settings.contactTitle?.trim() || "合作聯絡",
    description: settings.contactDesc?.trim() || undefined,
    email: settings.contactEmail?.trim(),
  };
}

export async function generateMetadata() {
  const contact = await getContact();
  if (!contact) return {};
  return { title: contact.title, description: contact.description, alternates: { canonical: "/contact" } };
}

type Props = { searchParams: Promise<{ type?: string | string[]; service?: string | string[] }> };

export default async function ContactPage({ searchParams }: Props) {
  const contact = await getContact();
  if (!contact) return notFound();
  const { title, description, email, settings } = contact;
  const [form, { type, service }] = await Promise.all([inquiryQueries.getFormAvailability(), searchParams]);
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
            <ContactForm types={form.types} services={form.services} typeParam={typeof type === "string" ? type : null}
              serviceParam={typeof service === "string" ? service : null} />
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
