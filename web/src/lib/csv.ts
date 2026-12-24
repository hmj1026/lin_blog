/** 後台匯出共用的 CSV 產生方式。 */

/**
 * 試算表可能當成公式執行的開頭：Tab 或換行，或略過前導空白後的 = + - @（含全形）。
 * 只有開頭錨定的單一量詞，沒有回溯成本。
 */
const FORMULA_START = /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/;

export type CsvValue = string | number | null | undefined;

/** 一律加引號；公式字元開頭時前置單引號，讓試算表當成文字。 */
export function csvField(value: CsvValue): string {
  const text = String(value ?? "");
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

const csvRow = (values: CsvValue[]) => `${values.map(csvField).join(",")}\r\n`;

/**
 * 逐列讀取、逐列輸出的下載回應；含 BOM 供試算表辨識 UTF-8，且不可快取。
 *
 * @param onError - 讀取中途失敗時回報錯誤類別（不含訊息），下載隨即中斷。
 */
export function csvResponse(
  filename: string,
  header: string[],
  rows: AsyncIterable<CsvValue[]>,
  onError: (code: string) => void = () => undefined
): Response {
  const iterator = rows[Symbol.asyncIterator]();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`\uFEFF${csvRow(header)}`));
    },
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) return controller.close();
        controller.enqueue(encoder.encode(csvRow(next.value)));
      } catch (error) {
        onError(error instanceof Error ? error.name : "UNKNOWN");
        controller.error(new Error("csv-export-failed"));
      }
    },
    async cancel() {
      await iterator.return?.();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
