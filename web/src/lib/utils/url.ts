import type { PostType } from "@/modules/posts/domain/post-type";

/**
 * 取得站點 URL
 * 
 * 注意：此函數直接讀取 process.env 而非 publicEnv，
 * 確保 Server Components 在 runtime 取得正確的環境變數值。
 * （NEXT_PUBLIC_* 變數會在 build time 被編譯進 client code，
 *  但 Server Side process.env 可在 runtime 正確讀取。）
 * 
 * - 生產環境：必須設定 NEXT_PUBLIC_SITE_URL，否則拋出錯誤
 * - 開發環境：允許使用預設值 http://localhost:3000
 * 
 * @returns 站點 URL（不含尾部斜線）
 * @throws Error 當生產環境未設定 NEXT_PUBLIC_SITE_URL 時
 */
export function getSiteUrl(): string {
  // 直接讀取 process.env 確保 Server Side runtime 使用正確值
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  
  if (siteUrl) {
    // 移除尾部斜線以確保一致性
    return siteUrl.replace(/\/$/, "");
  }
  
  // 生產環境必須設定 NEXT_PUBLIC_SITE_URL
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "NEXT_PUBLIC_SITE_URL 環境變數未設定。" +
      "在生產環境中必須設定此變數，例如：NEXT_PUBLIC_SITE_URL=https://example.com"
    );
  }
  
  // 開發環境使用預設值
  return "http://localhost:3000";
}

/** 文章頁的站內路徑。代稱必須編碼，否則含斜線、問號或中文的網址無法開啟。 */
export const postPath = (slug: string) => `/blog/${encodeURIComponent(slug)}` as const;

/** 分類頁的站內路徑。 */
export const categoryPath = (slug: string) => `/category/${encodeURIComponent(slug)}` as const;

/** 生活文章總覽；給分類代稱時為單一生活分類。 */
export const lifePath = (slug?: string) => (slug ? (`/life/${encodeURIComponent(slug)}` as const) : ("/life" as const));

/** 分類的公開網址：生活分類在生活總覽底下。 */
export const publicCategoryPath = (category: { slug: string; purpose?: string }) =>
  category.purpose === "LIFE" ? lifePath(category.slug) : categoryPath(category.slug);

/** 標籤頁的站內路徑。 */
export const tagPath = (tag: string) => `/tag/${encodeURIComponent(tag)}` as const;

export const casePath = (slug: string) => `/cases/${encodeURIComponent(slug)}` as const;

export function contentPath(slug: string, type: PostType) {
  return type === "CASE" ? casePath(slug) : postPath(slug);
}

/** 服務項目頁上單項服務的錨點；識別碼只含不需編碼的字元。 */
export const serviceAnchor = (serviceId: string) => `service-${serviceId}` as const;
export const servicePath = (serviceId: string) => `/services#${serviceAnchor(serviceId)}` as const;

/** 帶著想詢問的服務前往合作聯絡。 */
export const serviceInquiryPath = (serviceId: string) => `/contact?service=${encodeURIComponent(serviceId)}` as const;

/** 貼到社群平台的完整網址；來源標記讓 GA4 與站內統計分得出是哪個平台帶來的。 */
export const shareUrl = ({ path, slug, platform }: { path: string; slug: string; platform: string }) =>
  `${getSiteUrl()}${path}?utm_source=${platform}&utm_medium=social&utm_campaign=${encodeURIComponent(slug)}`;

/** 工具的公開網址。 */
export const toolPath = (slug: string) => `/tools/${encodeURIComponent(slug)}` as const;
