import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { PostViewTracker } from "@/components/post-view-tracker";

const fetchMock = vi.fn();
const sentBody = () => JSON.parse(fetchMock.mock.calls[0][1].body);

/** 指定這份文件最初開啟的網址。 */
function landOn(path: string) {
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ name: new URL(path, location.origin).href }] as never);
}

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue(new Response());
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(document, "referrer", "get").mockReturnValue("https://l.facebook.com/");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

it("直接開啟文章時送出上一頁與網址參數", () => {
  history.replaceState(null, "", "/blog/a?utm_source=line");
  landOn("/blog/a?utm_source=line");
  render(<PostViewTracker slug="a" source="frontend" />);
  expect(sentBody()).toEqual({ slug: "a", source: "frontend", referrer: "https://l.facebook.com/", search: "?utm_source=line" });
});

it("站內換頁到文章時算站內，不沿用最初的外部來源", () => {
  history.replaceState(null, "", "/blog/b?utm_source=line");
  landOn("/blog/a");
  render(<PostViewTracker slug="b" source="frontend" />);
  expect(sentBody()).toEqual({ slug: "b", source: "frontend", referrer: location.origin, search: "" });
});
