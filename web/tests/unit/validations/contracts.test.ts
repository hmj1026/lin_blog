import { afterEach, describe, expect, it, vi } from "vitest";
import { adminUserCreateSchema, adminUserUpdateSchema } from "@/lib/validations/admin-user.schema";
import { categorySchema } from "@/lib/validations/category.schema";
import { importPostSchema, postApiSchema, postSchema } from "@/lib/validations/post.schema";
import { roleUpsertSchema } from "@/lib/validations/role.schema";
import { aboutContentSchema, siteSettingSchema } from "@/lib/validations/site-setting.schema";
import { tagSchema } from "@/lib/validations/tag.schema";
import { userSchema } from "@/lib/validations/user.schema";
import { defaultNewsletterBudgets, newsletterBudgetsSchema } from "@/modules/newsletter/application/delivery-settings";
import { deferredRetentionDaysSchema } from "@/modules/newsletter/application/retention-policy";

const post = { slug: " a ", title: "a", excerpt: "b", content: "c" };
const taxonomy = { slug: " a ", name: "a" };
const user = { email: "a+b@example.org", roleId: "c12345678" };

describe.each([
  ["文章", postSchema, post, "title"],
  ["文章 API", postApiSchema, post, "title"],
  ["匯入", importPostSchema, post, "title"],
  ["分類", categorySchema, taxonomy, "name"],
  ["標籤", tagSchema, taxonomy, "name"],
  ["角色", roleUpsertSchema, { key: "a", name: "b" }, "key"],
  ["使用者", userSchema, user, "email"],
  ["建立帳號", adminUserCreateSchema, { ...user, password: "123456" }, "password"],
  ["更新帳號", adminUserUpdateSchema, { ...user, name: null }, "password"],
  ["站點", siteSettingSchema, { authorName: "  ", brandLogo: null }, "contactEmail"],
  ["關於", aboutContentSchema, { aboutAllowRawHtml: true, aboutShowRawHtmlToc: false }, "aboutAllowRawHtml"],
  ["電子報預算", newsletterBudgetsSchema, defaultNewsletterBudgets, "newsletterDailyLimit"],
] as const)("%s", (_, schema, valid, field) => {
  it("保留轉換、預設值、未知欄位處理及錯誤全文", () => {
    const inputs = [{ ...valid, extra: 1 }, {}, ...[undefined, null, "", 0, [], false].map(value => ({ ...valid, [field]: value }))];
    expect(inputs.map(input => {
      const result = schema.safeParse(input);
      return result.success ? result.data : result.error.issues.map(issue => issue.message).join("; ");
    })).toMatchSnapshot();
  });
});

it("保留格式、整數與期限邊界", () => {
  expect([
    categorySchema.parse({ ...taxonomy, navOrder: 2 ** 53 }),
    siteSettingSchema.parse({ facebookUrl: " https://example.org " }),
    ...[undefined, null, "", 29, 30, 30.5, 365, 366].map(value => deferredRetentionDaysSchema.safeParse(value).success),
    ...[
      postApiSchema.safeParse({ ...post, publishedAt: "2020-01-01T00:00Z" }),
      postApiSchema.safeParse({ ...post, status: "bad", authorId: "c1234567" }),
      siteSettingSchema.safeParse({ facebookUrl: "bad" }),
      siteSettingSchema.safeParse({ facebookUrl: 1 }),
      adminUserCreateSchema.safeParse({ ...user, password: "12345" }),
    ].map(result => result.error?.issues.map(issue => issue.message)),
  ]).toMatchSnapshot();
});

describe("環境變數", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("保留空網址、無效信箱、布林轉型與品質上限", async () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("UPLOAD_IMAGE_COMPRESSION", "false");
    vi.stubEnv("UPLOAD_IMAGE_QUALITY", "100");
    vi.stubEnv("NEWSLETTER_PRIVACY_EMAIL", "bad");
    vi.stubEnv("NEXTAUTH_SECRET", "x");
    const { env } = await import("@/env");
    expect([env.NEXT_PUBLIC_SITE_URL, env.UPLOAD_IMAGE_COMPRESSION, env.UPLOAD_IMAGE_QUALITY,
      env.NEWSLETTER_PRIVACY_EMAIL, (await import("@/env.public")).publicEnv.NEXT_PUBLIC_SITE_URL,
      (await import("@/env.auth")).authEnv]).toStrictEqual([undefined, true, 100, undefined, undefined, { NEXTAUTH_SECRET: "x" }]);
  });

  it("未設定選用欄位時使用預設值，正數上限沿用 Number 轉型", async () => {
    vi.stubEnv("UPLOAD_MAX_FILE_SIZE_MB", "1e999");
    vi.stubEnv("UPLOAD_IMAGE_QUALITY", undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_ENV", undefined);
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined);
    vi.stubEnv("NEWSLETTER_PRIVACY_EMAIL", " user@example.org ");
    const { env } = await import("@/env");
    const { publicEnv } = await import("@/env.public");
    expect([env.UPLOAD_MAX_FILE_SIZE_MB, env.UPLOAD_IMAGE_QUALITY, env.NEWSLETTER_PRIVACY_EMAIL,
      publicEnv.NEXT_PUBLIC_APP_ENV, publicEnv.NEXT_PUBLIC_SITE_URL]).toStrictEqual([
      Infinity, 85, "user@example.org", "local", undefined,
    ]);
  });

  it.each([
    ["NEXT_PUBLIC_APP_ENV", "other", "Invalid enum value. Expected 'local' | 'staging' | 'production', received 'other'", () => import("@/env.public")],
    ["UPLOAD_IMAGE_MAX_WIDTH", "-Infinity", "Number must be greater than 0", () => import("@/env")],
    ["UPLOAD_IMAGE_QUALITY", "Infinity", "Number must be less than or equal to 100", () => import("@/env")],
    ["NEXTAUTH_SECRET", undefined, "Required", () => import("@/env.auth")],
    ["NEXTAUTH_SECRET", "", "String must contain at least 1 character(s)", () => import("@/env.auth")],
    ["NEXT_PUBLIC_SITE_URL", "bad", "Invalid url", () => import("@/env.public")],
    ["DATABASE_URL", undefined, "Required", () => import("@/env")],
    ["UPLOAD_IMAGE_QUALITY", "101", "Number must be less than or equal to 100", () => import("@/env")],
    ["UPLOAD_IMAGE_QUALITY", "bad", "Expected number, received nan", () => import("@/env")],
  ] as const)("拒絕 %s = %s", async (key, value, message, load) => {
    vi.stubEnv(key, value);
    await expect(load()).rejects.toMatchObject({ issues: [{ message, path: [key] }] });
  });
});
