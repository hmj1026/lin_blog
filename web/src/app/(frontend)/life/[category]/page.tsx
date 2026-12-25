import { LifeListing, lifeMetadata, type LifeSearchParams } from "@/components/life-listing";

export const dynamic = "force-dynamic";

type LifeCategoryProps = { params: Promise<{ category: string }>; searchParams?: LifeSearchParams };

export async function generateMetadata({ params, searchParams }: LifeCategoryProps) {
  return lifeMetadata(searchParams, (await params).category);
}

export default async function LifeCategoryPage({ params, searchParams }: LifeCategoryProps) {
  return LifeListing({ searchParams, rawSlug: (await params).category });
}
