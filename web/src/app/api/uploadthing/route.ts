import { jsonError } from "@/lib/api-utils";

export async function POST() {
  return jsonError("尚未連接上傳供應商，請配置 UPLOADTHING_TOKEN 後實作", 501);
}
