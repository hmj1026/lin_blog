import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTemplate } from "@/components/templates";
import { ToolList } from "@/components/templates/tool-list";
import { getPageImage } from "@/lib/server/page-image";
import { listPublicTools } from "@/lib/server/tools-page";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  if (!(await listPublicTools()).length) return {};
  const title = "行銷工具箱";
  const description = "把文章裡的方法，變成打開就能用的工具。";
  return {
    title,
    description,
    alternates: { canonical: "/tools" },
    openGraph: {
      title,
      description,
      url: "/tools",
      type: "website",
      images: [{ url: "/og-default.jpg" }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-default.jpg"],
    },
  };
}
export default async function ToolsPage() {
  const tools = await listPublicTools();
  if (!tools.length) return notFound();
  const Template = await getTemplate("toolList", ToolList);
  return <Template tools={tools} headerImage={await getPageImage("tools-header")} />;
}
