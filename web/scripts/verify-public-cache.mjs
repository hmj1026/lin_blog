/**
 * 在正式映像（standalone + PostgreSQL）上驗證公開頁快取（ADR-0008）。
 * Playwright 跑的是開發伺服器、不會快取，所以快取行為只能在這裡證明。
 *
 * 前提：隔離 stack 已啟動、migration 已套用且 app 為 healthy。腳本會建立測試資料、
 * 重啟 app 容器，只能對用完即丟的資料庫執行。
 *
 * 環境變數：VERIFY_BASE_URL、VERIFY_APP_CONTAINER、VERIFY_DB_CONTAINER、
 * VERIFY_DB_USER、VERIFY_DB_NAME、CRON_SECRET；VERIFY_SITE_ORIGIN 為映像 build 時的站址。
 */
import { execFileSync } from "node:child_process";
import defaultHomepage from "./verify-default-homepage.json" with { type: "json" };

/** 讀取必要環境變數，缺少就中止。 */
function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`缺少環境變數 ${name}`);
  return value;
}

const BASE = required("VERIFY_BASE_URL");
const APP = required("VERIFY_APP_CONTAINER");
const DB = required("VERIFY_DB_CONTAINER");
const DB_USER = required("VERIFY_DB_USER");
const DB_NAME = required("VERIFY_DB_NAME");
const CRON_SECRET = required("CRON_SECRET");
const ORIGIN = process.env.VERIFY_SITE_ORIGIN || "http://localhost:3000";

const ADMIN_EMAIL = "cache-verify-admin@example.test";
const ADMIN_PASSWORD = "cache-verify-not-a-secret";
const CACHE_CONTROL = "s-maxage=60, stale-while-revalidate=240";
const CLASSIC = 'data-site-layout="classic"';
const EDITORIAL = 'data-site-layout="editorial"';

/** 執行 docker 指令並回傳輸出。 */
function docker(...args) {
  return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

/** 斷言失敗即中止，訊息指出是哪一步。 */
function check(condition, message) {
  if (!condition) throw new Error(message);
}

/** 所有快取回應的本體，最後統一確認不含管理者資料。 */
const cachedBodies = [];

/** 送出 GET，回傳狀態、快取標頭與本體。 */
async function get(path, cookie) {
  const response = await fetch(`${BASE}${path}`, {
    redirect: "manual",
    headers: cookie ? { cookie } : {},
  });
  const result = {
    path,
    status: response.status,
    cache: response.headers.get("x-nextjs-cache"),
    cacheControl: response.headers.get("cache-control") ?? "",
    etag: response.headers.get("etag"),
    location: response.headers.get("location") ?? "",
    body: await response.text(),
  };
  if (result.cacheControl.includes("s-maxage")) cachedBodies.push(result);
  return result;
}

/** 比對狀態碼與本體應含／不應含的字串。 */
function expectContent(response, { status = 200, has = [], lacks = [] }, label) {
  check(response.status === status, `${label} ${response.path}：狀態 ${response.status}，預期 ${status}`);
  for (const text of has) check(response.body.includes(text), `${label} ${response.path}：缺少「${text}」`);
  for (const text of lacks) check(!response.body.includes(text), `${label} ${response.path}：不應含「${text}」`);
}

/** 讓頁面進快取，並確認第二次是 HIT。 */
async function prime(path) {
  await get(path);
  const second = await get(path);
  check(second.cache === "HIT", `${path}：預熱後應為 HIT，實得 ${second.cache}`);
  return second;
}

let session = "";

/** 以管理者身分呼叫 API；非 2xx 即中止。 */
async function api(method, path, body) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie: session, origin: ORIGIN, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  check(response.ok, `${method} ${path} 回 ${response.status}：${text.slice(0, 300)}`);
  return JSON.parse(text).data ?? JSON.parse(text);
}

/** 版型只能隨首頁草稿發布；區塊與導覽沿用目前公開的內容，沒存過時用程式的預設值。 */
async function publishLayout(layout) {
  const stored = docker("exec", DB, "psql", "-U", DB_USER, "-d", DB_NAME, "-At", "-v", "ON_ERROR_STOP=1", "-c",
    `SELECT json_build_object('sections', "homeSections", 'navItems', "navItems") FROM "SiteAppearance" WHERE key = 'default'`).trim();
  const current = stored ? JSON.parse(stored) : {};
  const content = { sections: current.sections ?? defaultHomepage.sections, navItems: current.navItems ?? defaultHomepage.navItems, layout };
  const draft = await api("GET", "/api/page-drafts/homepage");
  const saved = await api("PUT", "/api/page-drafts/homepage", { content, revision: draft?.revision ?? 0 });
  await api("POST", "/api/page-drafts/homepage/publish", { revision: saved.revision });
}

/** NextAuth credentials 登入，回傳 cookie 標頭值。 */
async function login() {
  const csrf = await fetch(`${BASE}/api/auth/csrf`);
  const { csrfToken } = await csrf.json();
  const jar = csrf.headers.getSetCookie().map((value) => value.split(";")[0]);
  const response = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: jar.join("; "), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, email: ADMIN_EMAIL, password: ADMIN_PASSWORD, json: "true" }),
  });
  const cookies = response.headers.getSetCookie().map((value) => value.split(";")[0]);
  check(cookies.some((value) => value.includes("session-token")), `登入失敗：${response.status}`);
  return [...jar, ...cookies].join("; ");
}

const results = [];

/**
 * 一項異動：先讓每個受影響頁面進快取（HIT 且為舊內容），執行異動，
 * 緊接著的請求必須是 MISS 且為新內容；舊代稱改由 proxy 回 301（`after.movedTo`），不經快取。
 */
async function mutation(name, pages, act) {
  for (const page of pages) expectContent(await prime(page.path), page.before, `${name}（異動前）`);
  const output = await act();
  const seen = [];
  for (const page of pages) {
    const response = await get(page.path);
    const { movedTo } = page.after;
    if (movedTo) {
      check(response.status === 301 && response.location.endsWith(movedTo), `${name}：${page.path} 應 301 到 ${movedTo}，實得 ${response.status} ${response.location}`);
      check(response.cacheControl === "no-store", `${name}：${page.path} 轉址 Cache-Control 為「${response.cacheControl}」`);
    } else {
      check(response.cache === "MISS", `${name}：${page.path} 異動後應為 MISS，實得 ${response.cache}`);
      expectContent(response, page.after, `${name}（異動後）`);
    }
    seen.push(`${decodeURIComponent(page.path)} ${response.status} ${movedTo ? "轉址" : "MISS"}`);
  }
  results.push({ mutation: name, pages: seen.join(", ") });
  return output;
}

/** 不影響公開內容的操作：每個頁面執行後仍為 HIT，且與執行前是同一份內容。 */
async function unchanged(name, pages, act) {
  const before = [];
  for (const page of pages) {
    const primed = await prime(page.path);
    expectContent(primed, page.content, `${name}（執行前）`);
    before.push(primed);
  }
  const output = await act();
  const seen = [];
  for (const [index, page] of pages.entries()) {
    const response = await get(page.path);
    check(response.cache === "HIT", `${name}：${page.path} 執行後應仍為 HIT，實得 ${response.cache}`);
    check(response.etag === before[index].etag && response.body === before[index].body, `${name}：${page.path} 的內容改變了`);
    expectContent(response, page.content, `${name}（執行後）`);
    seen.push(`${decodeURIComponent(page.path)} ${response.status} HIT`);
  }
  results.push({ mutation: name, pages: seen.join(", ") });
  return output;
}

/** 公開中的文章：存成未發布的變更，回傳修訂號。 */
async function saveChanges(id, content) {
  const { updatedAt } = await api("GET", `/api/posts/${id}`);
  const { revision } = await api("PUT", `/api/posts/${id}/draft`, { content, revision: 0, publicRevision: Date.parse(updatedAt) });
  check(revision > 0, `儲存變更後沒有修訂號：${revision}`);
  return revision;
}

/** 發布未發布的變更。 */
const publishChanges = (id, revision) => api("POST", `/api/posts/${id}/draft/publish`, { revision });

const now = () => new Date().toISOString();

/** 文章的 API 本體。 */
function postBody(slug, title, extra = {}) {
  return {
    slug,
    title,
    excerpt: `${title} excerpt`,
    content: `<p>${title} body</p>`,
    status: "PUBLISHED",
    publishedAt: now(),
    ...extra,
  };
}

const postPath = (slug) => `/blog/${encodeURIComponent(slug)}`;

async function main() {
  docker("exec", APP, "node", "scripts/init-admin.js");
  docker("exec", "-e", `ADMIN_PASSWORD=${ADMIN_PASSWORD}`, APP, "node", "scripts/create-user.js", `--email=${ADMIN_EMAIL}`, "--role=ADMIN");
  session = await login();

  // ---- 基礎資料 ----
  // 「關於我」的開關隨首頁草稿發布，這裡直接寫入，由下一行的更新使快取失效
  docker("exec", DB, "psql", "-U", DB_USER, "-d", DB_NAME, "-v", "ON_ERROR_STOP=1", "-c", `UPDATE "SiteSetting" SET "showAbout" = true WHERE key = 'default'`);
  await api("PUT", "/api/site-settings", { siteName: "VerifySiteOne", showNewsletter: false });
  const category = await api("POST", "/api/categories", { slug: "vp-cat", name: "VPCatAlpha", showInNav: true, navOrder: 1 });
  const tag = await api("POST", "/api/tags", { slug: "vp-tag", name: "VPTagAlpha" });
  const inBoth = { categoryIds: [category.id], tagIds: [tag.id] };
  const base = await api("POST", "/api/posts", postBody("vp-base", "VPBasePost", inBoth));
  // 已發布的案例需要產業
  const industry = await api("POST", "/api/admin/industries", { slug: "vp-industry", name: "VPIndustry", enabled: true });
  await api("POST", "/api/posts", postBody("vp-case", "VPCase", { type: "CASE", industryId: industry.id }));
  const CAT = "/category/vp-cat";
  const TAG = "/tag/vp-tag";

  // ---- 標頭 ----
  const headers = [];
  // 前面的異動已整站失效，這裡的第一次請求一定是新產生
  await api("PUT", "/api/site-settings", { siteName: "VerifySiteOne" });
  for (const path of ["/", postPath("vp-base"), "/cases/vp-case", CAT, TAG]) {
    const first = await get(path);
    const second = await get(path);
    headers.push({ path, first: `${first.status} ${first.cache}`, second: `${second.status} ${second.cache}`, cacheControl: second.cacheControl });
    check(first.status === 200 && first.cache === "MISS", `${path}：第一次應為 200 MISS，實得 ${first.status} ${first.cache}`);
    check(second.cache === "HIT", `${path}：第二次應為 HIT，實得 ${second.cache}`);
    check(second.cacheControl === CACHE_CONTROL, `${path}：Cache-Control 為「${second.cacheControl}」`);
  }
  for (const path of ["/about", "/privacy", "/blog", "/cases", "/search?q=VPBase", "/sitemap.xml", "/newsletter/confirm", "/newsletter/manage"]) {
    const response = await get(path);
    headers.push({ path, first: `${response.status} ${response.cache}`, second: "-", cacheControl: response.cacheControl });
    check(response.status === 200, `${path}：狀態 ${response.status}`);
    check(!response.cacheControl.includes("s-maxage"), `${path}：不應可快取，實得「${response.cacheControl}」`);
  }
  await api("POST", "/api/posts", postBody("vp-draft", "VPDraftPost", { status: "DRAFT", publishedAt: null }));
  for (const path of [postPath("vp-nope"), "/cases/vp-nope", postPath("vp-draft"), "/category/vp-nope", "/tag/vp-nope", "/home/index"]) {
    const first = await get(path);
    const second = await get(path);
    headers.push({ path, first: `${first.status} ${first.cache}`, second: `${second.status} ${second.cache}`, cacheControl: second.cacheControl });
    check(first.status === 404 && second.status === 404, `${path}：應為 404，實得 ${first.status}/${second.status}`);
  }

  // ---- 草稿預覽繞過快取且不覆寫 ----
  const preview = await fetch(`${BASE}/api/preview?slug=vp-draft`, { redirect: "manual", headers: { cookie: session } });
  const bypass = preview.headers.getSetCookie().map((value) => value.split(";")[0]);
  const bypassOnly = bypass.find((cookie) => cookie.startsWith("__prerender_bypass="));
  check(bypassOnly, "預覽未設定 bypass cookie");
  const previewed = await get(postPath("vp-draft"), [session, ...bypass].join("; "));
  expectContent(previewed, { has: ["VPDraftPost"] }, "草稿預覽");
  check(!previewed.cacheControl.includes("s-maxage"), `草稿預覽不可快取：${previewed.cacheControl}`);
  expectContent(await get(postPath("vp-draft")), { status: 404 }, "預覽後匿名");

  expectContent(await get(postPath("vp-draft"), bypassOnly), { status: 404, lacks: ["VPDraftPost"] }, "僅帶 bypass cookie");
  const published = await get(postPath("vp-base"));
  expectContent(published, { has: ["VPBasePost"] }, "預覽後匿名讀取已發佈文章");
  check(published.cache === "HIT", `預覽後已發佈文章應為 HIT，實得 ${published.cache}`);

  // ---- 版型預覽只影響該管理者，且不帶出草稿 ----
  const layoutPreview = await fetch(`${BASE}/api/preview/layout`, {
    method: "POST",
    redirect: "manual",
    headers: { cookie: session, origin: ORIGIN },
    body: new URLSearchParams({ layout: "EDITORIAL" }),
  });
  check(layoutPreview.status === 303, `開始版型預覽應為 303，實得 ${layoutPreview.status}`);
  const layoutCookies = layoutPreview.headers.getSetCookie().map((value) => value.split(";")[0]);
  const withLayout = [session, ...layoutCookies].join("; ");
  const editorialHome = await get("/", withLayout);
  expectContent(editorialHome, { has: [EDITORIAL] }, "版型預覽");
  check(!editorialHome.cacheControl.includes("s-maxage"), `版型預覽不可快取：${editorialHome.cacheControl}`);
  expectContent(await get(postPath("vp-draft"), withLayout), { status: 404, lacks: ["VPDraftPost"] }, "版型預覽時的草稿文章");
  expectContent(await get("/", layoutCookies.join("; ")), { has: [CLASSIC] }, "未登入但帶預覽 cookie");
  expectContent(await prime("/"), { has: [CLASSIC], lacks: [EDITORIAL] }, "預覽後匿名首頁");

  // ---- 管理者身分不進快取 ----
  for (const path of ["/", postPath("vp-base"), "/cases/vp-case", CAT, TAG]) {
    const anonymous = await prime(path);
    const admin = await get(path, session);
    check(admin.cache === "HIT", `${path}：帶登入 cookie 應為 HIT，實得 ${admin.cache}`);
    check(admin.etag === anonymous.etag, `${path}：帶登入 cookie 的 ETag 與匿名不同`);
  }
  const entry = await fetch(`${BASE}/api/session/admin-entry`, { headers: { cookie: session } });
  check(entry.headers.get("cache-control") === "private, no-store", `admin-entry Cache-Control：${entry.headers.get("cache-control")}`);
  check((await entry.json()).data.adminUser?.email === ADMIN_EMAIL, "admin-entry 帶 cookie 應回管理者");
  const anonymousEntry = await (await fetch(`${BASE}/api/session/admin-entry`)).json();
  check(anonymousEntry.data.adminUser === null, "admin-entry 匿名應回 null");

  // ---- 舊代稱轉址：proxy 比對公開路徑後，公開頁仍由快取提供 ----
  const renamed = await api("POST", "/api/posts", postBody("vp-before", "VPRenamed"));
  await publishChanges(renamed.id, await saveChanges(renamed.id, postBody("vp-after", "VPRenamed")));
  const moved = await fetch(`${BASE}${postPath("vp-before")}`, { redirect: "manual" });
  check(moved.status === 301, `舊代稱應為 301，實得 ${moved.status}`);
  check(moved.headers.get("location")?.endsWith(postPath("vp-after")), `轉址目的：${moved.headers.get("location")}`);
  check(moved.headers.get("cache-control") === "no-store", `轉址 Cache-Control：${moved.headers.get("cache-control")}`);
  for (const path of ["/", postPath("vp-after"), CAT, TAG]) {
    const cached = await prime(path);
    check(cached.cacheControl === CACHE_CONTROL, `${path}：轉址比對後 Cache-Control 為「${cached.cacheControl}」`);
  }

  // ---- 草稿對草稿不失效 ----
  const draft = await api("POST", "/api/posts", postBody("vp-autosave", "VPAutosave", { status: "DRAFT", publishedAt: null }));
  await prime("/");
  await prime(postPath("vp-base"));
  await api("PUT", `/api/posts/${draft.id}`, postBody("vp-autosave", "VPAutosaveEdited", { status: "DRAFT", publishedAt: null }));
  for (const path of ["/", postPath("vp-base")]) {
    const response = await get(path);
    check(response.cache === "HIT", `草稿對草稿的 PUT 後 ${path} 應仍為 HIT，實得 ${response.cache}`);
  }
  results.push({ mutation: "草稿對草稿 PUT（不失效）", pages: "/ HIT, /blog/vp-base HIT" });

  // ---- 文章 ----
  const created = await mutation(
    "POST /api/posts（發佈）",
    [
      { path: postPath("vp-one"), before: { status: 404 }, after: { has: ["VPOnePost"] } },
      { path: "/", before: { lacks: ["VPOnePost"] }, after: { has: ["VPOnePost"] } },
      { path: CAT, before: { lacks: ["VPOnePost"] }, after: { has: ["VPOnePost"] } },
      { path: TAG, before: { lacks: ["VPOnePost"] }, after: { has: ["VPOnePost"] } },
    ],
    () => api("POST", "/api/posts", postBody("vp-one", "VPOnePost", inBoth)),
  );
  await mutation(
    "POST /api/posts/[id]/draft/publish（改 slug）",
    [
      { path: postPath("vp-one"), before: { has: ["VPOnePost"] }, after: { movedTo: postPath("vp-改名") } },
      { path: postPath("vp-改名"), before: { status: 404 }, after: { has: ["VPOnePost"] } },
    ],
    async () => publishChanges(created.id, await saveChanges(created.id, postBody("vp-改名", "VPOnePost", inBoth))),
  );
  const RENAMED = postPath("vp-改名");
  await mutation(
    "DELETE /api/posts/[id]（軟刪除）",
    [
      { path: RENAMED, before: { has: ["VPOnePost"] }, after: { status: 404 } },
      { path: CAT, before: { has: ["VPOnePost"] }, after: { lacks: ["VPOnePost"] } },
    ],
    () => api("DELETE", `/api/posts/${created.id}`),
  );
  await mutation(
    "PATCH /api/posts/[id]（復原）",
    [
      { path: RENAMED, before: { status: 404 }, after: { has: ["VPOnePost"] } },
      { path: CAT, before: { lacks: ["VPOnePost"] }, after: { has: ["VPOnePost"] } },
    ],
    () => api("PATCH", `/api/posts/${created.id}`, { restore: true }),
  );

  // 首頁只列最新 4 篇與精選：很舊的文章只有設為精選才會出現
  const old = await api("POST", "/api/posts", postBody("vp-old", "VPOldPost", { publishedAt: "2000-01-01T00:00:00.000Z" }));
  for (const n of [1, 2, 3, 4]) await api("POST", "/api/posts", postBody(`vp-fill-${n}`, `VPFill${n}`));
  await mutation(
    "PATCH /api/posts/[id]（featured）",
    [{ path: "/", before: { lacks: ["VPOldPost"] }, after: { has: ["VPOldPost"] } }],
    () => api("PATCH", `/api/posts/${old.id}`, { featured: true }),
  );
  await mutation(
    "POST /api/posts/batch",
    [
      { path: postPath("vp-base"), before: { has: ["VPBasePost"] }, after: { status: 404 } },
      { path: CAT, before: { has: ["VPBasePost"] }, after: { lacks: ["VPBasePost"] } },
    ],
    () => api("POST", "/api/posts/batch", { action: "draft", postIds: [base.id] }),
  );
  await api("POST", "/api/posts/batch", { action: "publish", postIds: [base.id] });
  await mutation(
    "POST /api/posts/import",
    [
      { path: postPath("vp-imported"), before: { status: 404 }, after: { has: ["VPImported"] } },
      { path: "/", before: { lacks: ["VPImported"] }, after: { has: ["VPImported"] } },
    ],
    () => api("POST", "/api/posts/import", { posts: [postBody("vp-imported", "VPImported")] }),
  );

  // ---- 未發布的變更：儲存不失效，發布才失效 ----
  const edited = await unchanged(
    "PUT /api/posts/[id]/draft（不失效）",
    [
      ...[RENAMED, CAT, TAG].map((path) => ({ path, content: { has: ["VPOnePost"], lacks: ["VPSecondTitle"] } })),
      { path: "/", content: { lacks: ["VPSecondTitle"] } },
    ],
    () => saveChanges(created.id, postBody("vp-改名", "VPSecondTitle", inBoth)),
  );
  await mutation(
    "POST /api/posts/[id]/draft/publish",
    [
      ...[RENAMED, CAT, TAG].map((path) => ({
        path, before: { has: ["VPOnePost"], lacks: ["VPSecondTitle"] }, after: { has: ["VPSecondTitle"], lacks: ["VPOnePost"] },
      })),
      { path: "/", before: { lacks: ["VPSecondTitle"] }, after: { has: ["VPSecondTitle"] } },
    ],
    () => publishChanges(created.id, edited),
  );

  const versions = await api("GET", `/api/posts/${created.id}/versions`);
  const list = Array.isArray(versions) ? versions : versions.versions;
  const original = list.find((version) => version.title === "VPOnePost");
  check(original, "找不到可還原的版本");
  await unchanged(
    "POST /api/posts/[id]/versions/[versionId]（公開中，不失效）",
    [{ path: RENAMED, content: { has: ["VPSecondTitle"], lacks: ["VPOnePost"] } }],
    () => api("POST", `/api/posts/${created.id}/versions/${original.id}`, { draftRevision: 0 }),
  );
  const restored = await api("GET", `/api/posts/${created.id}/draft`);
  await mutation(
    "POST /api/posts/[id]/draft/publish（還原的版本）",
    [{ path: RENAMED, before: { has: ["VPSecondTitle"] }, after: { has: ["VPOnePost"], lacks: ["VPSecondTitle"] } }],
    () => publishChanges(created.id, restored.revision),
  );

  // ---- 分類 ----
  const second = await mutation(
    "POST /api/categories",
    [
      { path: "/category/vp-second", before: { status: 404 }, after: { has: ["VPCatSecond"] } },
      { path: "/", before: { lacks: ["VPCatSecond"] }, after: { has: ["VPCatSecond"] } },
    ],
    () => api("POST", "/api/categories", { slug: "vp-second", name: "VPCatSecond", showInNav: true }),
  );
  await mutation(
    "PUT /api/categories/[id]（改名，導覽更新）",
    [
      { path: "/", before: { has: ["VPCatAlpha"] }, after: { has: ["VPCatRenamed"], lacks: ["VPCatAlpha"] } },
      { path: postPath("vp-base"), before: { has: ["VPCatAlpha"] }, after: { has: ["VPCatRenamed"] } },
    ],
    () => api("PUT", `/api/categories/${category.id}`, { slug: "vp-cat", name: "VPCatRenamed", showInNav: true, navOrder: 1 }),
  );
  await mutation(
    "DELETE /api/categories/[id]",
    [
      { path: "/category/vp-second", before: {}, after: { status: 404 } },
      { path: "/", before: { has: ["VPCatSecond"] }, after: { lacks: ["VPCatSecond"] } },
    ],
    () => api("DELETE", `/api/categories/${second.id}`),
  );
  await mutation(
    "PATCH /api/categories/[id]（復原）",
    [
      { path: "/category/vp-second", before: { status: 404 }, after: {} },
      { path: "/", before: { lacks: ["VPCatSecond"] }, after: { has: ["VPCatSecond"] } },
    ],
    () => api("PATCH", `/api/categories/${second.id}`, {}),
  );
  await mutation(
    "PATCH /api/categories/[id]（合併）",
    [
      { path: "/category/vp-second", before: {}, after: { movedTo: CAT } },
      { path: "/", before: { has: ["VPCatSecond"] }, after: { lacks: ["VPCatSecond"] } },
    ],
    () => api("PATCH", `/api/categories/${second.id}`, { mergeIntoId: category.id }),
  );

  // ---- 標籤 ----
  const fresh = await mutation(
    "POST /api/tags（快取中的 404 變 200）",
    [{ path: "/tag/vp-fresh", before: { status: 404 }, after: { has: ["VPTagFresh"] } }],
    () => api("POST", "/api/tags", { slug: "vp-fresh", name: "VPTagFresh" }),
  );
  await mutation(
    "PUT /api/tags/[id]",
    [
      { path: "/tag/vp-fresh", before: {}, after: { movedTo: "/tag/vp-fresher" } },
      { path: "/tag/vp-fresher", before: { status: 404 }, after: {} },
    ],
    () => api("PUT", `/api/tags/${fresh.id}`, { slug: "vp-fresher", name: "VPTagFresher" }),
  );
  await mutation(
    "DELETE /api/tags/[id]",
    [{ path: "/tag/vp-fresher", before: {}, after: { status: 404 } }],
    () => api("DELETE", `/api/tags/${fresh.id}`),
  );
  await mutation(
    "PATCH /api/tags/[id]（復原）",
    [{ path: "/tag/vp-fresher", before: { status: 404 }, after: {} }],
    () => api("PATCH", `/api/tags/${fresh.id}`, {}),
  );
  await mutation(
    "PATCH /api/tags/[id]（合併）",
    [
      { path: "/tag/vp-fresher", before: {}, after: { movedTo: TAG } },
      { path: TAG, before: {}, after: {} },
    ],
    () => api("PATCH", `/api/tags/${fresh.id}`, { mergeIntoId: tag.id }),
  );

  // ---- 站點設定 ----
  await mutation(
    "PUT /api/site-settings（站名，所有頁面）",
    ["/", postPath("vp-base"), "/cases/vp-case", CAT, TAG].map((path) => ({
      path,
      before: { has: ["VerifySiteOne"] },
      after: { has: ["VerifySiteTwo"], lacks: ["VerifySiteOne"] },
    })),
    () => api("PUT", "/api/site-settings", { siteName: "VerifySiteTwo" }),
  );
  for (const [layout, before, after] of [["EDITORIAL", CLASSIC, EDITORIAL], ["CLASSIC", EDITORIAL, CLASSIC]]) {
    await mutation(
      `發布首頁草稿改版型（${layout}，所有頁面）`,
      ["/", postPath("vp-base"), CAT, TAG].map((path) => ({ path, before: { has: [before] }, after: { has: [after], lacks: [before] } })),
      () => publishLayout(layout),
    );
  }
  await mutation(
    "PUT /api/site-settings/about",
    [{ path: "/", before: {}, after: {} }],
    () => api("PUT", "/api/site-settings/about", { aboutTitle: "VPAbout", aboutContent: "<p>about</p>", aboutAllowRawHtml: false, aboutShowRawHtmlToc: false }),
  );
  const form = 'aria-label="Newsletter 訂閱"';
  await mutation(
    "PATCH /api/admin/subscribers/settings（訂閱開關）",
    [{ path: "/", before: { lacks: [form] }, after: { has: [form] } }],
    () => api("PATCH", "/api/admin/subscribers/settings", { showNewsletter: true }),
  );

  // ---- 排程發佈 ----
  await api("POST", "/api/posts", postBody("vp-scheduled", "VPScheduled", { status: "SCHEDULED" }));
  await mutation(
    "GET /api/cron/publish-scheduled",
    [
      { path: postPath("vp-scheduled"), before: { status: 404 }, after: { has: ["VPScheduled"] } },
      { path: "/", before: { lacks: ["VPScheduled"] }, after: { has: ["VPScheduled"] } },
    ],
    async () => {
      const response = await fetch(`${BASE}/api/cron/publish-scheduled`, { headers: { authorization: `Bearer ${CRON_SECRET}` } });
      const body = await response.json();
      check(body.published?.some((post) => post.slug === "vp-scheduled"), `排程未發佈：${response.status} ${JSON.stringify(body)}`);
    },
  );

  // ---- 所有快取回應都不含管理者資料 ----
  for (const { path, body } of cachedBodies) {
    check(!body.includes(ADMIN_EMAIL), `${path}：快取內容含管理者 email`);
    check(!body.includes('href="/admin') && !body.includes('\\"/admin'), `${path}：快取內容含後台連結`);
  }

  // ---- 重啟後第一次請求就是資料庫內容 ----
  await prime("/");
  docker("stop", APP);
  // 停機期間直接改資料庫：重啟後若仍看到舊站名，代表送出了舊快取或 build 產物
  docker("exec", DB, "psql", "-U", DB_USER, "-d", DB_NAME, "-v", "ON_ERROR_STOP=1", "-c", `UPDATE "SiteSetting" SET "siteName" = 'VerifySiteRestart' WHERE key = 'default'`);
  docker("start", APP);
  // 用不經快取、也不是健康檢查路徑的端點等待啟動
  for (let attempt = 0; ; attempt++) {
    try {
      if ((await fetch(`${BASE}/api/session/admin-entry`)).ok) break;
    } catch (error) {
      if (attempt === 59) throw error;
    }
    check(attempt < 59, "重啟後 app 沒有回應");
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const home = await get("/");
  expectContent(home, { has: ["VerifySiteRestart"], lacks: ["VerifySiteTwo"] }, "重啟後");
  // 健康檢查也請求 `/`，可能搶先產生快取；文章頁沒有其他請求者，必須是 MISS
  const article = await get(postPath("vp-base"));
  check(article.cache === "MISS", `重啟後文章頁應為 MISS，實得 ${article.cache}`);
  expectContent(article, { has: ["VerifySiteRestart"] }, "重啟後");

  console.table(headers);
  console.table(results);
  console.log(`重啟後第一次請求：/ ${home.status} ${home.cache}，文章頁 ${article.status} ${article.cache}，皆為資料庫現值`);
  console.log(`檢查了 ${cachedBodies.length} 個可快取回應，皆不含管理者 email 與後台連結`);
  console.log("VERDICT: PASS");
}

main().catch((error) => {
  console.error("VERDICT: FAIL |", error.message);
  process.exit(1);
});
