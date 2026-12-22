import { z } from "zod";

/** 對外訊息沿用既有型別名稱，避免將輸入值寫入錯誤。 */
function received(value: unknown) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isNaN(value)) return "nan";
  if (value instanceof Date) return "date";
  return typeof value;
}

/** 只套用在公開驗證契約，避免改動第三方套件的全域錯誤設定。 */
export const error: z.core.$ZodErrorMap = issue => {
  if (issue.input === undefined) return "Required";
  switch (issue.code) {
    case "invalid_type":
      if (issue.expected === "date" && issue.input instanceof Date) return "Invalid date";
      return `Expected ${issue.expected}, received ${received(issue.input)}`;
    case "invalid_value": {
      const options = issue.values.map(value => `'${String(value)}'`).join(" | ");
      if (typeof issue.input !== "string" && typeof issue.input !== "number") {
        return `Expected ${options}, received ${received(issue.input)}`;
      }
      return `Invalid enum value. Expected ${options}, received '${issue.input}'`;
    }
    case "too_small":
      return `Number must be greater than ${issue.inclusive ? "or equal to " : ""}${issue.minimum}`;
    case "too_big":
      return `Number must be less than or equal to ${issue.maximum}`;
  }
};

export const text = z.string({ error });
export const flag = z.boolean({ error });
export const email = z.email({ error: issue => issue.code === "invalid_format" ? "Invalid email" : error(issue) });
/** 沿用原有 CUID 長度與字元限制，避免拒絕既有識別碼。 */
export const cuid = text.regex(/^c[^\s-]{8,}$/i, "Invalid cuid");

/** URL 僅驗證，不移除輸入中的空白或換行。 */
export const url = text.refine(value => URL.canParse(value), "Invalid url");

/** 本機儲存使用相對路徑，空網址等同未設定。 */
export const optionalUrl = text.optional().transform(value => value === "" ? undefined : value).pipe(url.optional());

/** 字串型別通過後才檢查長度，避免空陣列產生第二則錯誤。 */
export function requiredText(min = 1, message = `String must contain at least ${min} character(s)`) {
  return text.refine(value => value.length >= min, message);
}

/** 導覽順序未設安全整數上限，預算與天數由各自的範圍檢查限制。 */
export const integer = z.number({ error }).refine(Number.isInteger, "Expected integer, received float");
