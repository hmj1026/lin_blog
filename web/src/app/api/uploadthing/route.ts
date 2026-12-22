import { jsonError } from "@/lib/api-utils";

// 公開快取不受影響：尚未實作，不寫入資料

export async function POST() {
  return jsonError("尚未連接上傳供應商，請配置 UPLOADTHING_TOKEN 後實作", 501);
}
