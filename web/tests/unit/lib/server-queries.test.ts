import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    cache: (fn: (...args: unknown[]) => unknown) => {
      const store = new Map<string, unknown>();
      return (...args: unknown[]) => {
        const key = args.length ? JSON.stringify(args) : "__no-args__";
        if (store.has(key)) return store.get(key);
        const result = fn(...args);
        store.set(key, result);
        return result;
      };
    },
  };
});

const mockPostsUseCases = {
  listSameCategoryPosts: vi.fn(),
  listPublishedPosts: vi.fn(),
};

const mockSiteSettingsUseCases = {
  getDefault: vi.fn(),
  getNewsletterSettings: vi.fn(),
};

const mockNewsletterUseCases = {
  listSubscriptions: vi.fn(),
  countSubscriptionsByStatus: vi.fn(),
  countSubscriberGrowth: vi.fn(),
};

const mockGetNewsletterAcquisitionState = vi.fn();
const mockGetNewsletterManagementState = vi.fn();
const mockNewsletterAdministration = { getStatus: vi.fn() };
const mockNewsletterDeliveryUseCases = { getStatus: vi.fn() };
const mockNewsletterRecovery = { list: vi.fn() };
const mockNewsletterBackfillPreview = { get: vi.fn() };
const mockNewsletterBackfillBatch = { get: vi.fn(), list: vi.fn() };

vi.mock("@/modules/posts", () => ({
  postsUseCases: mockPostsUseCases,
}));

vi.mock("@/modules/site-settings", () => ({
  siteSettingsUseCases: mockSiteSettingsUseCases,
}));

vi.mock("@/modules/newsletter", () => ({
  newsletterUseCases: mockNewsletterUseCases,
  getNewsletterAcquisitionState: mockGetNewsletterAcquisitionState,
  getNewsletterManagementState: mockGetNewsletterManagementState,
  newsletterAdministration: mockNewsletterAdministration,
  newsletterDeliveryUseCases: mockNewsletterDeliveryUseCases,
  newsletterRecovery: mockNewsletterRecovery,
  newsletterBackfillPreview: mockNewsletterBackfillPreview,
  newsletterBackfillBatch: mockNewsletterBackfillBatch,
}));

describe("server-queries", () => {
  it("同分類查詢忽略分類順序和文章內文，篇數不同時分開快取", async () => {
    const { postsQueries } = await import("@/lib/server-queries");
    const post = { slug: "p", categories: [{ id: "b" }, { id: "a" }], content: "內文" };
    await postsQueries.listSameCategoryPosts({ post, take: 3 });
    await postsQueries.listSameCategoryPosts({ post: { slug: "p", categories: [...post.categories].reverse() }, take: 3 });
    await postsQueries.listSameCategoryPosts({ post, take: 1 });
    expect(mockPostsUseCases.listSameCategoryPosts).toHaveBeenCalledTimes(2);
  });

  beforeEach(() => {
    vi.resetModules();
    mockPostsUseCases.listPublishedPosts.mockReset();
    mockSiteSettingsUseCases.getDefault.mockReset();
    mockSiteSettingsUseCases.getNewsletterSettings.mockReset();
    mockNewsletterUseCases.countSubscriptionsByStatus.mockReset();
    mockNewsletterUseCases.countSubscriberGrowth.mockReset();
    mockGetNewsletterAcquisitionState.mockReset();
    mockGetNewsletterManagementState.mockReset();
    mockNewsletterAdministration.getStatus.mockReset();
    mockNewsletterDeliveryUseCases.getStatus.mockReset();
    mockNewsletterRecovery.list.mockReset();
    mockNewsletterBackfillPreview.get.mockReset();
    mockNewsletterBackfillBatch.get.mockReset();
    mockNewsletterBackfillBatch.list.mockReset();
  });

  it("deduplicates same parameters within a request", async () => {
    mockPostsUseCases.listPublishedPosts.mockResolvedValue([]);
    const { postsQueries } = await import("@/lib/server-queries");

    await postsQueries.listPublishedPosts({ tag: "design", take: 6 });
    await postsQueries.listPublishedPosts({ take: 6, tag: "design" });

    expect(mockPostsUseCases.listPublishedPosts).toHaveBeenCalledTimes(1);
  });

  it("does not reuse cache for different parameters", async () => {
    mockPostsUseCases.listPublishedPosts.mockResolvedValue([]);
    const { postsQueries } = await import("@/lib/server-queries");

    await postsQueries.listPublishedPosts({ tag: "design" });
    await postsQueries.listPublishedPosts({ tag: "strategy" });

    expect(mockPostsUseCases.listPublishedPosts).toHaveBeenCalledTimes(2);
  });

  it("deduplicates site settings reads", async () => {
    mockSiteSettingsUseCases.getDefault.mockResolvedValue({ siteName: "Lin Blog" });
    const { siteSettingsQueries } = await import("@/lib/server-queries");

    await siteSettingsQueries.getDefault();
    await siteSettingsQueries.getDefault();

    expect(mockSiteSettingsUseCases.getDefault).toHaveBeenCalledTimes(1);
  });

  it("deduplicates Newsletter administration reads", async () => {
    mockNewsletterAdministration.getStatus.mockResolvedValue({ ready: false });
    mockNewsletterDeliveryUseCases.getStatus.mockResolvedValue({ counts: {}, worker: null });
    mockNewsletterRecovery.list.mockResolvedValue([]);
    const { newsletterQueries } = await import("@/lib/server-queries");

    await newsletterQueries.getAdministrationStatus();
    await newsletterQueries.getAdministrationStatus();
    await newsletterQueries.getDeliveryStatus();
    await newsletterQueries.getDeliveryStatus();
    await newsletterQueries.listRecoveryItems();
    await newsletterQueries.listRecoveryItems();

    expect(mockNewsletterAdministration.getStatus).toHaveBeenCalledTimes(1);
    expect(mockNewsletterDeliveryUseCases.getStatus).toHaveBeenCalledTimes(1);
    expect(mockNewsletterRecovery.list).toHaveBeenCalledTimes(1);
  });

  it("shares one settings read across public Newsletter states and the privacy policy", async () => {
    const settings = { showNewsletter: true, newsletterEmailEnabled: false, newsletterRetentionDays: 180 };
    mockSiteSettingsUseCases.getNewsletterSettings.mockResolvedValue(settings);
    mockGetNewsletterAcquisitionState.mockReturnValue({ state: "deferred", retentionDays: 180 });
    mockGetNewsletterManagementState.mockReturnValue("unavailable");
    const { newsletterQueries, siteSettingsQueries } = await import("@/lib/server-queries");

    await expect(newsletterQueries.getAcquisitionState()).resolves.toEqual({ state: "deferred", retentionDays: 180 });
    await newsletterQueries.getAcquisitionState();
    await expect(newsletterQueries.getManagementState()).resolves.toBe("unavailable");
    await siteSettingsQueries.getNewsletterSettings();

    expect(mockSiteSettingsUseCases.getNewsletterSettings).toHaveBeenCalledTimes(1);
    expect(mockGetNewsletterAcquisitionState).toHaveBeenCalledTimes(1);
    expect(mockGetNewsletterAcquisitionState).toHaveBeenCalledWith(settings);
    expect(mockGetNewsletterManagementState).toHaveBeenCalledWith(settings);
  });

  it("propagates settings failures so public entry points can fail closed", async () => {
    mockSiteSettingsUseCases.getNewsletterSettings.mockRejectedValue(new Error("settings unavailable"));
    const { newsletterQueries } = await import("@/lib/server-queries");

    await expect(newsletterQueries.getAcquisitionState()).rejects.toThrow("settings unavailable");
    await expect(newsletterQueries.getManagementState()).rejects.toThrow("settings unavailable");
  });

  it("分別去除重複的訂閱關係狀態統計與訂閱者成長查詢", async () => {
    mockNewsletterUseCases.countSubscriptionsByStatus.mockResolvedValue({ PENDING: 1, CONFIRMED: 2, UNSUBSCRIBED: 3 });
    mockNewsletterUseCases.countSubscriberGrowth.mockResolvedValue({ last7Days: 1, last30Days: 2 });
    const { newsletterQueries } = await import("@/lib/server-queries");

    await newsletterQueries.countSubscriptionsByStatus();
    await newsletterQueries.countSubscriptionsByStatus();
    await newsletterQueries.countSubscriberGrowth();
    await newsletterQueries.countSubscriberGrowth();

    expect(mockNewsletterUseCases.countSubscriptionsByStatus).toHaveBeenCalledTimes(1);
    expect(mockNewsletterUseCases.countSubscriberGrowth).toHaveBeenCalledTimes(1);
  });

  it("deduplicates Newsletter preview, batch, and settings reads", async () => {
    mockNewsletterBackfillPreview.get.mockResolvedValue({ id: "preview" });
    mockNewsletterBackfillBatch.get.mockResolvedValue({ id: "batch" });
    mockNewsletterBackfillBatch.list.mockResolvedValue([]);
    mockSiteSettingsUseCases.getNewsletterSettings.mockResolvedValue({ newsletterEmailEnabled: false });
    const { newsletterQueries, siteSettingsQueries } = await import("@/lib/server-queries");

    await newsletterQueries.getBackfillPreview("preview");
    await newsletterQueries.getBackfillPreview("preview");
    await newsletterQueries.getBackfillBatch("batch");
    await newsletterQueries.getBackfillBatch("batch");
    await newsletterQueries.listBackfillBatches();
    await newsletterQueries.listBackfillBatches();
    await siteSettingsQueries.getNewsletterSettings();
    await siteSettingsQueries.getNewsletterSettings();

    expect(mockNewsletterBackfillPreview.get).toHaveBeenCalledTimes(1);
    expect(mockNewsletterBackfillBatch.get).toHaveBeenCalledTimes(1);
    expect(mockNewsletterBackfillBatch.list).toHaveBeenCalledTimes(1);
    expect(mockSiteSettingsUseCases.getNewsletterSettings).toHaveBeenCalledTimes(1);
  });
});
