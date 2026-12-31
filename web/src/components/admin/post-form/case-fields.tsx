"use client";

import { useState } from "react";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { ALT_TEXT_MAX_LENGTH } from "@/modules/media/presentation/media-filters";
import { ANONYMOUS_CASE_LABEL, CASE_BRAND_NAME_LIMIT, CASE_METRIC_LIMITS, displayedPeriod, missingMetricField, type CaseMetric } from "@/modules/posts/client";
import { CoverUploader } from "./cover-uploader";
import { Field } from "./field";

export type IndustryOption = { id: string; name: string };

type Props = {
  industries: IndustryOption[];
  industryId: string;
  onIndustryChange: (id: string) => void;
  metrics: CaseMetric[];
  onMetricsChange: (metrics: CaseMetric[]) => void;
  casePeriod: string;
  onCasePeriodChange: (value: string) => void;
  caseCoverImage: string;
  onCaseCoverChange: (url: string) => void;
  caseCoverImageAlt: string;
  onCaseCoverAltChange: (value: string) => void;
  onCoverError: (message: string) => void;
  /** 依封面順序決定、前台實際顯示的圖；沒有時為空字串。 */
  previewCover: string;
  brandName: string;
  onBrandNameChange: (value: string) => void;
  brandPublic: boolean;
  onBrandPublicChange: (value: boolean) => void;
  title: string;
  excerpt: string;
  industryError?: string;
  unreadableMetrics: number;
  onDiscardUnreadable: () => void;
};

const EMPTY_METRIC: CaseMetric = { name: "", value: "", period: "", basis: "", sourceNote: "", public: false };

const TEXT_FIELDS = [
  { key: "name", label: "名稱" },
  { key: "value", label: "數值" },
  { key: "basis", label: "口徑（選填，公開）" },
  { key: "sourceNote", label: "來源備註（選填，僅後台）" },
] as const;

/** 公開前的確認；`index` 為 null 代表品牌名稱。 */
type Pending = { index: number | null };

/** 產業、品牌名稱、成果指標與卡片預覽；只在類型為實戰案例時顯示。 */
export function CaseFields(props: Props) {
  const { industries, industryId, metrics, onMetricsChange, brandName, brandPublic, industryError, unreadableMetrics, casePeriod } = props;
  const invalidIndex = metrics.findIndex(metric => metric.public && missingMetricField(metric));
  const invalidKey = invalidIndex < 0 ? undefined : missingMetricField(metrics[invalidIndex]);
  const periodMissing = metrics.some((metric) => metric.public && !displayedPeriod(metric, casePeriod));
  const ownPeriods = metrics.flatMap(({ period }, index) => (period.trim() ? [`第 ${index + 1} 筆：${period}`] : []));
  const [discarding, setDiscarding] = useState(false);
  // hydration 前的輸入不會進到狀態
  const hydrated = useHydrated();
  const [pending, setPending] = useState<Pending | null>(null);

  const patch = (index: number, change: Partial<CaseMetric>) =>
    onMetricsChange(metrics.map((metric, i) => (i === index ? { ...metric, ...change } : metric)));

  function move(index: number, offset: number) {
    const target = index + offset;
    if (target < 0 || target >= metrics.length) return;
    onMetricsChange(metrics.map((metric, i) => (i === index ? metrics[target] : i === target ? metrics[index] : metric)));
  }

  function confirmPublic() {
    if (pending?.index === null) props.onBrandPublicChange(true);
    else if (pending) patch(pending.index, { public: true });
    setPending(null);
  }

  return (
    <fieldset disabled={!hydrated} className="min-w-0 space-y-4 admin-card p-4">
      <legend className="sr-only">實戰案例欄位</legend>
      <h2 className="font-semibold text-primary">實戰案例欄位</h2>

      <Field label="產業" htmlFor="post-industry" error={industryError} errorId="post-industry-error">
        <select id="post-industry" className="admin-input" value={industryId} onChange={(event) => props.onIndustryChange(event.target.value)}
          aria-invalid={industryError ? true : undefined} aria-describedby={industryError ? "post-industry-error" : undefined}>
          <option value="">未選擇</option>
          {industries.map((industry) => <option key={industry.id} value={industry.id}>{industry.name}</option>)}
        </select>
        <p className="text-xs text-base-300">草稿可以留空；發布或排程前必須選擇。</p>
      </Field>

      <Field label="品牌名稱" htmlFor="post-brand-name">
        <input id="post-brand-name" className="admin-input" maxLength={CASE_BRAND_NAME_LIMIT} value={brandName}
          onChange={(event) => props.onBrandNameChange(event.target.value)} />
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
          <input type="checkbox" checked={brandPublic}
            onChange={(event) => (event.target.checked ? setPending({ index: null }) : props.onBrandPublicChange(false))} />
          公開顯示品牌名稱
        </label>
        <p className="text-xs text-base-300">這個設定只控制此欄位。不公開時前台標示「{ANONYMOUS_CASE_LABEL}」；標題、內文、SEO 與圖片是否出現客戶名稱，請自行確認。</p>
      </Field>

      <CoverUploader purpose="caseCover" label="案例封面" coverImage={props.caseCoverImage} onError={props.onCoverError}
        onCoverChange={(url, change) => {
          props.onCaseCoverChange(url);
          // 換了另一張圖，原本的描述不再適用
          if (!change?.sameImage) props.onCaseCoverAltChange("");
        }}
        onPick={({ src, alt }) => {
          props.onCaseCoverChange(src);
          props.onCaseCoverAltChange(alt);
        }} />
      <p className="text-xs text-base-300">留空時依序使用文章封面與內文第一張圖；都沒有時只顯示文字。</p>
      <Field label="案例封面替代文字" htmlFor="post-case-cover-alt">
        <input id="post-case-cover-alt" className="w-full admin-input" maxLength={ALT_TEXT_MAX_LENGTH} value={props.caseCoverImageAlt}
          onChange={(event) => props.onCaseCoverAltChange(event.target.value)} placeholder="描述案例封面（留空使用案例標題）" />
      </Field>

      {unreadableMetrics ? (
        <div className="space-y-2 rounded-lg border border-warning-line bg-warning-soft p-3 text-sm text-warning">
          <p role="alert">有 {unreadableMetrics} 筆指標資料格式不符，無法讀取。儲存時不會變更指標，原資料保留。</p>
          <Button id="post-metrics" type="button" size="sm" variant="secondary" onClick={() => setDiscarding(true)}>捨棄無法讀取的項目</Button>
        </div>
      ) : null}

      <fieldset disabled={unreadableMetrics > 0} aria-label="成果指標" className="min-w-0 space-y-3">
        <p className="text-sm font-semibold text-primary">成果指標（最多 {CASE_METRIC_LIMITS.count} 筆）</p>
        <Field label="統計期間" htmlFor="post-casePeriod" error={periodMissing ? "公開指標前請填寫統計期間" : undefined} errorId="post-casePeriod-error">
          <input id="post-casePeriod" className="w-full admin-input" maxLength={CASE_METRIC_LIMITS.period} value={casePeriod}
            onChange={(event) => props.onCasePeriodChange(event.target.value)}
            aria-invalid={periodMissing || undefined} aria-describedby={`${periodMissing ? "post-casePeriod-error " : ""}post-casePeriod-hint`} />
          <p id="post-casePeriod-hint" className="text-xs text-base-300">所有指標共用，例如「2026 年 1 至 6 月」。</p>
          {!casePeriod.trim() && ownPeriods.length ? (
            <p role="status" className="text-sm text-warning">各筆指標目前使用原本的期間（{ownPeriods.join("、")}）。填寫後，全部改用這裡的統計期間。</p>
          ) : null}
        </Field>
        {metrics.map((metric, index) => (
          <div key={index} role="group" aria-label={`第 ${index + 1} 筆指標`} className="space-y-2 rounded-lg border border-line p-3">
            {TEXT_FIELDS.map(({ key, label }) => (
              <label key={key} className="grid gap-1 text-sm font-semibold text-primary">
                {label}
                <input id={!unreadableMetrics && index === invalidIndex && key === invalidKey ? "post-metrics" : undefined} className="w-full admin-input font-normal" maxLength={CASE_METRIC_LIMITS[key]} value={metric[key]}
                  onChange={(event) => patch(index, { [key]: event.target.value })} />
              </label>
            ))}
            <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-primary">
              <input type="checkbox" aria-label={`公開第 ${index + 1} 筆指標`} checked={metric.public}
                onChange={(event) => (event.target.checked ? setPending({ index }) : patch(index, { public: false }))} />
              公開這筆指標
            </label>
            {metric.public && missingMetricField(metric)
              ? <p role="alert" className="text-sm text-danger">公開前請填寫名稱與數值</p>
              : null}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="secondary" aria-label={`上移第 ${index + 1} 筆指標`} onClick={() => move(index, -1)}>上移</Button>
              <Button type="button" size="sm" variant="secondary" aria-label={`下移第 ${index + 1} 筆指標`} onClick={() => move(index, 1)}>下移</Button>
              <Button type="button" size="sm" variant="ghost" aria-label={`移除第 ${index + 1} 筆指標`}
                onClick={() => onMetricsChange(metrics.filter((_, i) => i !== index))}>移除</Button>
            </div>
          </div>
        ))}
        <Button id={!unreadableMetrics && !metrics.length ? "post-metrics" : undefined} type="button" size="sm" variant="secondary" disabled={metrics.length >= CASE_METRIC_LIMITS.count}
          onClick={() => onMetricsChange([...metrics, EMPTY_METRIC])}>新增指標</Button>
      </fieldset>

      <section aria-label="案例卡片預覽" className="space-y-2 rounded-lg border border-line bg-base-50 p-3 text-sm">
        <p className="text-xs font-semibold text-base-300">卡片預覽</p>
        {props.previewCover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={props.previewCover} alt="案例卡片封面" className="aspect-video w-full max-w-sm rounded-lg border border-line object-contain" />
        ) : null}
        <p className="text-xs font-semibold text-accent-600">{industries.find(({ id }) => id === industryId)?.name ?? "未選擇產業"}</p>
        <p>{brandPublic && brandName.trim() ? brandName : ANONYMOUS_CASE_LABEL}</p>
        <p className="break-words font-semibold text-primary">{props.title || "（未填標題）"}</p>
        <p className="break-words text-base-300">{props.excerpt}</p>
        <ul className="space-y-1">
          {metrics.map((metric, index) => (
            <li key={index} className="break-words">
              <span>{metric.name}</span><span className="ml-1 font-semibold">{metric.value}</span>
              {metric.public && !missingMetricField(metric) && displayedPeriod(metric, casePeriod) ? null : <span className="text-base-300">（不公開）</span>}
            </li>
          ))}
        </ul>
      </section>

      <ConfirmationDialog
        open={discarding}
        title="捨棄無法讀取的指標？"
        description="下次儲存會以畫面上的指標取代原資料，無法讀取的項目將移除。"
        confirmLabel="確認捨棄"
        onConfirm={() => { props.onDiscardUnreadable(); setDiscarding(false); }}
        onCancel={() => setDiscarding(false)}
      />

      <ConfirmationDialog
        open={pending !== null}
        title={pending?.index === null ? "公開品牌名稱？" : "公開這筆指標？"}
        description={pending?.index === null
          ? "請確認已取得客戶授權。公開後可能被搜尋引擎或他人保存，即使改回不公開也無法收回。"
          : "請確認數字來源正確，且已取得公開授權。公開後可能被他人保存而無法收回。"}
        confirmLabel="確認公開"
        onConfirm={confirmPublic}
        onCancel={() => setPending(null)}
      />
    </fieldset>
  );
}
