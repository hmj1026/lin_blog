/** 媒體選擇器相關測試共用的 API 替身。 */
export const libraryImage = (id: string, altText: string | null = `${id} 的替代文字`) => ({
  id, originalName: `${id}.png`, mimeType: "image/png", size: 1, createdAt: "2026-01-01T00:00:00Z",
  src: `/api/files/${id}`, altText, caption: null,
});

const reply = (data: unknown, status = 200, message?: string) =>
  new Response(JSON.stringify({ success: status < 400, data, message }), { status });

export function mediaLibraryFetch({
  items = [libraryImage("a")], totalPages = 1, deleted = [] as string[],
} = {}) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname === "/api/uploads" && init?.method === "POST") return reply({ id: "new", src: "/api/files/new" });
    if (url.pathname === "/api/uploads") {
      return reply({ items, page: Number(url.searchParams.get("page")), totalPages });
    }
    const id = url.pathname.split("/").at(-1)!;
    const upload = items.find((item) => item.id === id);
    return !upload || deleted.includes(id) ? reply(null, 404, "檔案不存在") : reply({ ok: true, upload, references: [] });
  };
}
