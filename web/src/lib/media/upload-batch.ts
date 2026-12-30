import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";

export type UploadFailure = { file: File; message: string };

const RATE_LIMITED_MESSAGE = "上傳過於頻繁，請約 5 分鐘後再試";

/**
 * 逐一上傳檔案，單檔失敗不影響其餘檔案，回傳失敗清單。
 *
 * 伺服器會把整個檔案讀入記憶體，因此不並行送出。遇到限流（429）時停止，
 * 尚未送出的檔案一併列為失敗，供稍後重試。
 */
export async function uploadBatch(files: File[], onProgress: (current: number) => void): Promise<UploadFailure[]> {
  const result: { errors: UploadFailure[] } = { errors: [] };
  for (const [index, file] of files.entries()) {
    onProgress(index + 1);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch("/api/uploads", { method: "POST", body });
      if (response.status === 429) {
        return [...result.errors, ...files.slice(index).map((rest) => ({ file: rest, message: RATE_LIMITED_MESSAGE }))];
      }
      const json = await parseApiResponse<unknown>(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "上傳失敗"));
    } catch (error) {
      result.errors.push({ file, message: requestErrorMessage(error, "上傳失敗") });
    }
  }
  return result.errors;
}

/** 相同原因的檔案合併成一行。 */
export function describeUploadFailures(failures: UploadFailure[]): string {
  return [...new Set(failures.map((item) => item.message))]
    .map((message) => `${message}：${failures.filter((item) => item.message === message).map((item) => `「${item.file.name}」`).join("、")}`)
    .join("\n");
}
