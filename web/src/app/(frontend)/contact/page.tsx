import { notFound } from "next/navigation";
import { getTemplate } from "@/components/templates";
import { ContactTemplate } from "@/components/templates/contact";
import { getPageImage } from "@/lib/server/page-image";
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
  const Contact = await getTemplate("contact", ContactTemplate);
  // 只交出社群連結需要的欄位：整份設定含其他頁面未消毒的內文
  const { showFacebook, facebookUrl, showInstagram, instagramUrl, showThreads, threadsUrl, showLine, lineUrl } = settings;
  const social = { showFacebook, facebookUrl, showInstagram, instagramUrl, showThreads, threadsUrl, showLine, lineUrl };
  return (
    <Contact title={title} description={description} email={email} settings={social} form={form}
      typeParam={typeof type === "string" ? type : null} serviceParam={typeof service === "string" ? service : null}
      headerImage={await getPageImage("contact-header")} />
  );
}
