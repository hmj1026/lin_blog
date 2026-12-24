import { expect, it } from "vitest";
import { toRedirectLookup } from "@/modules/posts/domain/slug-redirects";

it("網址編碼不正確時往外拋，由呼叫端決定如何記錄", () => {
  expect(() => toRedirectLookup("/blog/%E0%A4%A", new URLSearchParams())).toThrow(URIError);
});
