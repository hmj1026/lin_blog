import "server-only";

/** 將授權管理 API 回應標記為私有且禁止快取。 */
export function privateNoStore(response: Response): Response {
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
