import { describe, expect, it, vi } from "vitest";
import { csvField, csvResponse } from "@/lib/csv";

describe("CSV", () => {
  it.each(["=1", "+1", "-1", "@a", "\ta", "\ra"])("公式字元開頭 %j 前置單引號", (value) => {
    expect(csvField(value)).toBe(`"'${value}"`);
  });

  it.each(["\n=1", "\n一般", "＝1", "＋1", "－1", "＠a", "  =1", " \t +1", "\u3000＝1"])("換行、全形與前導空白組合 %j 也前置單引號", (value) => {
    expect(csvField(value)).toBe(`"'${value}"`);
  });

  it.each(["  一般", "a=1", "a\n=1"])("%j 不會被當成公式，維持原樣", (value) => {
    expect(csvField(value)).toBe(`"${value}"`);
  });

  it.each([
    ["一般", '"一般"'],
    ['有"引號",與逗號\n換行', '"有""引號"",與逗號\n換行"'],
    [null, '""'],
    [12, '"12"'],
  ])("%j 輸出為 %s", (value, expected) => {
    expect(csvField(value)).toBe(expected);
  });

  it("逐列串流輸出，含 BOM 與 CRLF，標示不可快取", async () => {
    async function* rows() {
      yield ["a", "=b"];
    }

    const response = csvResponse("data.csv", ["甲", "乙"], rows());
    const bytes = new Uint8Array(await response.arrayBuffer());

    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe('"甲","乙"\r\n"a","\'=b"\r\n');
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="data.csv"');
  });

  it("讀取中途失敗時中斷下載並回報類別", async () => {
    const onError = vi.fn();
    async function* rows(): AsyncGenerator<string[]> {
      throw new TypeError("secret");
    }

    await expect(csvResponse("data.csv", ["甲"], rows(), onError).text()).rejects.toThrow();
    expect(onError).toHaveBeenCalledWith("TypeError");
  });
});
