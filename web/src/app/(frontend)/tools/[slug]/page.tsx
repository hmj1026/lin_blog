import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTemplate } from "@/components/templates";
import { ToolDetail } from "@/components/templates/tool-detail";
import { getPublicTool } from "@/lib/server/tools-page";
import { toolPath } from "@/lib/utils/url";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const view = await getPublicTool((await params).slug);
  if (!view) return {};
  const { tool } = view;
  const title = tool.content.seoTitle.trim() || tool.content.name;
  const description = tool.content.seoDescription.trim() || tool.content.summary;
  const image = tool.content.ogImage || "/og-default.jpg";
  const url = toolPath(tool.slug);
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: "website",
      images: [{ url: image }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
  };
}
export default async function ToolPage({ params }: Props) {
  const view = await getPublicTool((await params).slug);
  if (!view) return notFound();
  const Template = await getTemplate("toolDetail", ToolDetail);
  return <Template {...view} />;
}
