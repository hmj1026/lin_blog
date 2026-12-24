import Link from "next/link";
import { formatTaipeiDateTime } from "@/lib/format";

type Props = { total: number; latest: Array<{ id: string; typeName: string; createdAt: Date }> };

/** 未讀合作聯絡；只顯示邀約類型與收件時間，不含任何訪客資料。 */
export function DashboardInquiries({ total, latest }: Props) {
  return (
    <section className="admin-card space-y-3 p-5" aria-labelledby="dashboard-inquiries-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="dashboard-inquiries-heading" className="font-semibold text-primary">合作聯絡</h2>
        <Link href={"/admin/inquiries?status=UNREAD" as never} className="inline-flex min-h-11 items-center text-sm font-semibold text-purple underline underline-offset-4">
          {total} 筆未讀聯絡
        </Link>
      </div>
      {latest.length === 0 ? <p className="text-sm text-base-300">目前沒有未讀聯絡</p> : (
        <ul className="divide-y divide-line">
          {latest.map((item) => (
            <li key={item.id}>
              <Link href={`/admin/inquiries/${item.id}` as never} className="flex min-h-11 flex-wrap items-center justify-between gap-2 text-sm text-primary hover:underline">
                <span>{item.typeName}</span>{" "}
                <span className="text-base-300">{formatTaipeiDateTime(item.createdAt).slice(0, 16)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
