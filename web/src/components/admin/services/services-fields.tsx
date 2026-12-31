import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { SERVICES_LIMITS, type Service, type ServicesPage } from "@/modules/site-pages/client";
import { PageSearchFields } from "../content-editor/page-search-fields";
import { MoveButtons } from "../homepage/move-buttons";
import { MediaPicker } from "../media-picker";
import { Field } from "../post-form/field";
import { StatusBadge } from "../status-badge";

/** 沒有識別碼的清單項目另外帶 key，排序後輸入框與焦點才會跟著同一項移動；不儲存。 */
export type Concern = ServicesPage["concerns"][number] & { key: string };
export type Step = ServicesPage["steps"][number] & { key: string };
/** 依輸入框 id 取得要處理的問題；尚未按發布前沒有內容。 */
export type FieldErrors = ReadonlyMap<string, string>;

type TextProps = {
  id: string; label: string; value: string; onChange: (value: string) => void; errors: FieldErrors;
  maxLength?: number; rows?: number; hint?: string; placeholder?: string;
};

/** 單行或多行文字；錯誤與說明都與輸入框關聯。 */
export function TextField({ id, label, value, onChange, errors, rows, hint, ...input }: TextProps) {
  const error = errors.get(id);
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined;
  const props = {
    id, value, className: "w-full admin-input", "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, ...input,
  };
  return (
    <Field label={label} htmlFor={id} error={error} errorId={`${id}-error`}>
      {rows
        ? <textarea {...props} rows={rows} onChange={(event) => onChange(event.target.value)} />
        : <input {...props} onChange={(event) => onChange(event.target.value)} />}
      {hint && <p id={`${id}-hint`} className="text-xs text-base-300">{hint}</p>}
    </Field>
  );
}

/** 一組可排序的項目，附標題、說明與新增按鈕。 */
export function ListSection({ title, description, add, children }: { title: string; description?: string; add: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 admin-card p-5">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-primary">{title}</h2>
        {description && <p className="text-sm text-base-300">{description}</p>}
      </div>
      {children}
      {add}
    </section>
  );
}

const ROW = "min-w-0 space-y-4 rounded-lg border border-line bg-surface p-4";
const serviceName = ({ name }: Service, index: number) => name.trim() || `第 ${index + 1} 項服務`;

export function ConcernRow({ concerns, index, services, errors, onChange, onRemove }: {
  concerns: Concern[]; index: number; services: Service[]; errors: FieldErrors;
  onChange: (concerns: Concern[]) => void; onRemove: () => void;
}) {
  const { text, serviceId } = concerns[index];
  const name = `第 ${index + 1} 個困擾`;
  const selectId = `concern-${index}-service`;
  const error = errors.get(selectId);
  const update = (patch: Partial<Concern>) => onChange(concerns.map((item, at) => (at === index ? { ...item, ...patch } : item)));
  return (
    <fieldset aria-label={name} className={ROW}>
      <TextField id={`concern-${index}-text`} label="困擾" value={text} maxLength={SERVICES_LIMITS.concernText} errors={errors}
        onChange={(value) => update({ text: value })} />
      <Field label="對應的服務" htmlFor={selectId} error={error} errorId={`${selectId}-error`}>
        <select id={selectId} className="w-full admin-input" value={serviceId} aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${selectId}-error` : undefined} onChange={(event) => update({ serviceId: event.target.value })}>
          <option value="">請選擇</option>
          {serviceId && !services.some(({ id }) => id === serviceId) && <option value={serviceId}>（已不存在的服務）</option>}
          {services.map((service, at) => (
            <option key={service.id} value={service.id}>{serviceName(service, at)}{service.enabled ? "" : "（已下架）"}</option>
          ))}
        </select>
      </Field>
      <div className="flex flex-wrap gap-2">
        <MoveButtons name={text.trim() || name} items={concerns} index={index} onChange={onChange} />
        <Button type="button" size="sm" variant="ghost" aria-label={`移除${name}`} onClick={onRemove}>移除</Button>
      </div>
    </fieldset>
  );
}

export function ServiceRow({ services, index, published, errors, onChange, onRemove }: {
  services: Service[]; index: number;
  /** 發布過的服務只能下架，識別碼才不會遺失。 */
  published: boolean;
  errors: FieldErrors; onChange: (services: Service[]) => void; onRemove: () => void;
}) {
  const service = services[index];
  const name = serviceName(service, index);
  const field = (key: string) => `service-${service.id}-${key}`;
  const update = (patch: Partial<Service>) => onChange(services.map((item) => (item.id === service.id ? { ...item, ...patch } : item)));
  return (
    <fieldset aria-label={name} className={ROW}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="min-w-0 break-words font-semibold text-primary">{name}</h3>
        <StatusBadge tone={service.enabled ? "success" : "neutral"}>{service.enabled ? "上架中" : "已下架"}</StatusBadge>
      </div>
      <TextField id={field("name")} label="名稱" value={service.name} maxLength={SERVICES_LIMITS.serviceName} errors={errors}
        onChange={(value) => update({ name: value })} />
      <TextField id={field("summary")} label="一句說明" value={service.summary} maxLength={SERVICES_LIMITS.serviceSummary} errors={errors}
        onChange={(value) => update({ summary: value })} />
      <TextField id={field("items")} label="服務內容" rows={4} value={service.items.join("\n")} errors={errors}
        hint={`一行一項，最多 ${SERVICES_LIMITS.serviceItems} 項，每項最多 ${SERVICES_LIMITS.serviceItem} 個字`}
        onChange={(value) => update({ items: value.split("\n") })} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="mr-auto flex min-h-11 items-center gap-3 text-sm text-primary">
          <input type="checkbox" checked={service.enabled} onChange={(event) => update({ enabled: event.target.checked })} />
          上架
        </label>
        <MoveButtons name={name} items={services} index={index} onChange={onChange} />
        {!published && <Button type="button" size="sm" variant="ghost" aria-label={`移除${name}`} onClick={onRemove}>移除</Button>}
      </div>
    </fieldset>
  );
}

export function StepRow({ steps, index, errors, onChange, onRemove }: {
  steps: Step[]; index: number; errors: FieldErrors; onChange: (steps: Step[]) => void; onRemove: () => void;
}) {
  const { title, description } = steps[index];
  const name = `第 ${index + 1} 步`;
  const update = (patch: Partial<Step>) => onChange(steps.map((item, at) => (at === index ? { ...item, ...patch } : item)));
  return (
    <fieldset aria-label={name} className={ROW}>
      <TextField id={`step-${index}-title`} label="步驟名稱" value={title} maxLength={SERVICES_LIMITS.stepTitle} errors={errors}
        onChange={(value) => update({ title: value })} />
      <TextField id={`step-${index}-description`} label="步驟說明" value={description} maxLength={SERVICES_LIMITS.stepDescription} errors={errors}
        onChange={(value) => update({ description: value })} />
      <div className="flex flex-wrap gap-2">
        <MoveButtons name={title.trim() || name} items={steps} index={index} onChange={onChange} />
        <Button type="button" size="sm" variant="ghost" aria-label={`移除${name}`} onClick={onRemove}>移除</Button>
      </div>
    </fieldset>
  );
}

type Settings = Pick<ServicesPage, "published" | "seoTitle" | "seoDescription" | "ogImage">;

/** 公開狀態、搜尋文字與分享圖片。 */
export function ServicesSettings({ value, errors, onChange }: { value: Settings; errors: FieldErrors; onChange: (patch: Partial<Settings>) => void }) {
  const publishedError = errors.get("services-published");
  const imageError = errors.get("services-og-image");
  return (
    <>
      <div>
        <label className="flex min-h-11 items-center gap-3 text-sm text-primary">
          <input id="services-published" type="checkbox" checked={value.published} aria-describedby={publishedError && "services-published-error"}
            onChange={(event) => onChange({ published: event.target.checked })} />
          前台啟用此頁
        </label>
        {publishedError && <p id="services-published-error" className="text-sm text-danger">{publishedError}</p>}
        <p className="text-sm text-base-300">導覽連結預設關閉，頁面公開後可到「外觀與首頁」的導覽項目開啟。</p>
      </div>
      <PageSearchFields idPrefix="services" value={value} limits={SERVICES_LIMITS}
        descriptionPlaceholder="留空時使用頁面說明" onChange={onChange} />
      <div id="services-og-image" tabIndex={-1}>
        <Field label="分享圖片" error={imageError}>
          {isSiteImage(value.ogImage) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={value.ogImage} alt="分享圖片預覽" className="max-h-40 max-w-full justify-self-start rounded-lg" />
          )}
          <div className="flex flex-wrap items-center gap-2">
            <MediaPicker purpose="sharing" onSelect={({ src }) => onChange({ ogImage: src })} />
            {value.ogImage && <Button type="button" variant="secondary" aria-label="移除分享圖片" onClick={() => onChange({ ogImage: "" })}>移除</Button>}
          </div>
          <p className="text-xs text-base-300">留空時使用網站預設的分享圖片。</p>
        </Field>
      </div>
    </>
  );
}
