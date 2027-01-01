import { describe, expect, it } from "vitest";
import { containsPlaceholder, visibleContent } from "@/modules/shared/publishable-content";

describe("共用發布內容檢查", () => {
  it("辨認待補標記", () => {
    expect(containsPlaceholder("文字【待補】" )).toBe(true);
    expect(containsPlaceholder("文字待補")).toBe(false);
  });
  it("解碼實體並串接行內標籤，略過不可見內容", () => {
    expect(visibleContent("<p>【待<b>補】</b>&amp;文字</p><script>隱藏</script><style>隱藏</style><!--隱藏-->" )).toEqual({ text: "【待補】&文字", hasImage: false });
    expect(visibleContent("<p>\u200b\u200d\ufeff</p><img src=' /a '>" )).toEqual({ text: "", hasImage: true });
    expect(visibleContent("<img src=' '>")).toEqual({ text: "", hasImage: false });
  });
});
