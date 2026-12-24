import { NextRequest as BaseNextRequest } from "next/server";

/**
 * 模擬本站管理頁面送出的請求：未指定 Origin 時帶上本站來源（與伺服器的判定依據相同）。
 * 驗證拒絕行為的測試請直接用原生 `Request`。
 */
function withOrigin<Init extends RequestInit>(url: string, init?: Init) {
  const headers = new Headers(init?.headers);
  if (!headers.has("origin")) headers.set("origin", new URL(process.env.NEXT_PUBLIC_SITE_URL || url).origin);
  return { ...init, headers } as Init;
}

export class Request extends globalThis.Request {
  constructor(url: string, init?: RequestInit) {
    super(url, withOrigin(url, init));
  }
}

export class NextRequest extends BaseNextRequest {
  constructor(url: string, init?: ConstructorParameters<typeof BaseNextRequest>[1]) {
    super(url, withOrigin(url, init));
  }
}
