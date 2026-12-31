/** GA4 預設管道的中文名稱；未列出的管道顯示原名。 */
const CHANNEL_LABELS = new Map(Object.entries({
  "Organic Search": "自然搜尋",
  "Organic Social": "自然社群",
  Direct: "直接造訪",
  "AI Assistant": "AI 助理",
  Referral: "推薦連結",
  Email: "電子郵件",
  "Organic Video": "自然影音",
  "Organic Shopping": "自然購物",
  "Paid Search": "付費搜尋",
  "Paid Social": "付費社群",
  "Paid Video": "付費影音",
  "Paid Shopping": "付費購物",
  "Paid Other": "其他付費",
  "Cross-network": "跨聯播網廣告",
  Display: "多媒體廣告",
  Affiliates: "聯盟行銷",
  Audio: "音訊",
  SMS: "簡訊",
  "Mobile Push Notifications": "推播通知",
  Unassigned: "未分類",
}));
const DEVICE_LABELS = new Map(Object.entries({ mobile: "手機", desktop: "電腦", tablet: "平板", "smart tv": "電視", bot: "機器人" }));

export const NO_DATA = "—";

export const channelLabel = (channel: string) => CHANNEL_LABELS.get(channel) ?? channel;
export const deviceLabel = (device: string) => DEVICE_LABELS.get(device) ?? "其他";
export const formatCount = (value: number) => value.toLocaleString("zh-TW");
export const formatPercent = (value: number | null) => (value === null ? NO_DATA : `${Math.round(value * 100)}%`);
export const formatShare = (value: number, total: number) => formatPercent(total ? value / total : null);
/** YYYY-MM-DD 轉成 月/日。 */
export const formatMonthDay = (date: string) => date.split("-").slice(1).map(Number).join("/");

export function formatDuration(value: number | null): string {
  if (value === null) return NO_DATA;
  const seconds = Math.round(value);
  return `${Math.floor(seconds / 60)} 分 ${String(seconds % 60).padStart(2, "0")} 秒`;
}
