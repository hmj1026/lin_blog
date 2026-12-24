import { LifeListing, lifeMetadata, type LifeSearchParams } from "@/components/life-listing";

// 讀取 searchParams 分頁，與 /blog 相同採動態渲染
export const dynamic = "force-dynamic";

type LifePageProps = { searchParams?: LifeSearchParams };

export function generateMetadata({ searchParams }: LifePageProps) {
  return lifeMetadata(searchParams);
}

export default function LifePage({ searchParams }: LifePageProps) {
  return LifeListing({ searchParams });
}
