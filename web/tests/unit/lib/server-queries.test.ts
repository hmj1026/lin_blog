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
  listPublishedPosts: vi.fn(),
};

const mockSiteSettingsUseCases = {
  getDefault: vi.fn(),
  getNewsletterSettings: vi.fn(),
};

const mockNewsletterUseCases = {
  listSubscribers: vi.fn(),
  countSubscriberGrowth: vi.fn(),
  countSubscriberSummary: vi.fn(),
};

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
  newsletterAdministration: mockNewsletterAdministration,
  newsletterDeliveryUseCases: mockNewsletterDeliveryUseCases,
  newsletterRecovery: mockNewsletterRecovery,
  newsletterBackfillPreview: mockNewsletterBackfillPreview,
  newsletterBackfillBatch: mockNewsletterBackfillBatch,
}));

describe("server-queries", () => {
  beforeEach(() => {
    vi.resetModules();
    mockPostsUseCases.listPublishedPosts.mockReset();
    mockSiteSettingsUseCases.getDefault.mockReset();
    mockSiteSettingsUseCases.getNewsletterSettings.mockReset();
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
