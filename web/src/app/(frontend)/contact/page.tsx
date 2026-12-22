import { notFound } from "next/navigation";
import { SocialLinks } from "@/components/social-links";
import { siteSettingsQueries } from "@/lib/server-queries";

export const dynamic = "force-dynamic";

/** 未發布時回傳 null；讀取失敗則拋錯，避免搜尋引擎把暫時故障當成頁面已移除。 */
async function getContact() {
  const settings = await siteSettingsQueries.getDefault();
  if (!settings?.showContact) return null;
  return {
    settings,
    title: settings.contactTitle?.trim() || "聯絡我",
    description: settings.contactDesc?.trim() || undefined,
    email: settings.contactEmail?.trim(),
  };
}

export async function generateMetadata() {
  const contact = await getContact();
  return contact ? { title: contact.title, description: contact.description } : {};
}

export default async function ContactPage() {
  const contact = await getContact();
  if (!contact) return notFound();
  const { title, description, email, settings } = contact;
  return (
    <article className="section-shell space-y-6 py-12">
      <h1 className="font-display text-4xl text-primary dark:text-amber-100">{title}</h1>
      {description && <p className="whitespace-pre-line">{description}</p>}
      {email && <a className="block break-all underline" href={`mailto:${email}`}>{email}</a>}
      <SocialLinks settings={settings} />
    </article>
  );
}
