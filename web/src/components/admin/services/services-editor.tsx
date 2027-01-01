"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { FEATURED_CASE_CODE } from "@/lib/errors";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import {
  findServicesProblems, keepPublishedServices, SERVICES_LIMITS, type ServicesPage,
} from "@/modules/site-pages/client";
import { AdminFeedback } from "../admin-feedback";
import { describeAllChanges, describeSearchChanges, FixedPageFrame } from "../content-editor/fixed-page-frame";
import { CaseChoice, type Choices } from "../homepage/section-fields";
import { useDraft, type DraftState } from "../use-draft";
import { ConcernRow, ListSection, ServiceRow, ServicesSettings, StepRow, TextField, type Concern, type Step } from "./services-fields";

const NO_ERRORS: ReadonlyMap<string, string> = new Map();
const CASE_REJECTED = "精選案例須是已公開的案例，請重新選擇";
const CASE_FIELD = "services-case-choice";
const focusField = (id: string) => document.getElementById(id)?.focus();
// 平板觸控也會用到，按鈕至少 44px 高
const TOUCH = "min-w-0 space-y-6 [&_.ui-button]:min-h-11 [&_.ui-button]:min-w-11";

/** 發布確認中只列名稱的項目。 */
const OTHER_FIELDS: ReadonlyArray<readonly [string, (page: ServicesPage) => unknown]> = [
  ["標題", ({ title }) => title],
  ["說明", ({ intro }) => intro],
  ["困擾", ({ concerns }) => concerns],
  // 上下架另外列出服務名稱
  ["服務內容", ({ services }) => services.map(({ id, name, summary, items }) => ({ id, name, summary, items }))],
  ["案例", ({ caseId }) => caseId],
  ["合作流程", ({ steps }) => steps],
  ["分享圖片", ({ ogImage }) => ogImage],
];

/** 發布會改變的項目；公開狀態、上下架與搜尋文字逐項說明，都沒變時為空字串。他人剛發布的服務會照伺服器的規則保留並下架，也列入。 */
function describePublish(before: ServicesPage, content: ServicesPage): string {
  const after = keepPublishedServices(content, before);
  const online = ({ services }: ServicesPage) => new Set(services.filter(({ enabled }) => enabled).map(({ id }) => id));
  const [was, is] = [online(before), online(after)];
  const names = (ids: Set<string>, others: Set<string>) =>
    after.services.filter(({ id }) => ids.has(id) && !others.has(id)).map(({ name }) => name).join("、");
  const [opened, closed] = [names(is, was), names(was, is)];
  return describeAllChanges([
    ...(before.published === after.published ? [] : [after.published
      ? "前台啟用狀態：服務項目（/services）會公開。"
      : "前台啟用狀態：服務項目（/services）會下架並回應 404，導覽與網站地圖不再列出。"]),
    ...(opened ? [`上架服務：${opened}`] : []),
    ...(closed ? [`下架服務：${closed}`] : []),
    ...describeSearchChanges(before, after),
  ], before, after, OTHER_FIELDS);
}

async function requestServiceId(): Promise<string> {
  const response = await fetch("/api/service-ids", { method: "POST" });
  const json = await parseApiResponse<{ id: string }>(response);
  if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "無法新增服務"));
  return json.data.id;
}

type Props = Pick<Choices, "cases" | "caseProblem" | "casesClosed"> & {
  /** 目前公開的內容。 */
  initial: ServicesPage;
  draft: DraftState<ServicesPage>;
  publicRevision: number;
  canPublish: boolean;
};

/** 服務項目頁的草稿；停止編輯後自動儲存，發布後才公開。 */
export function ServicesEditor({ initial, draft, publicRevision, canPublish, ...choices }: Props) {
  const router = useRouter();
  const [start] = useState(() => keepPublishedServices({ ...initial, ...draft?.content }, initial));
  const [fields, setFields] = useState(start);
  const [concerns, setConcerns] = useState<Concern[]>(() => start.concerns.map((item, index) => ({ ...item, key: `${index}` })));
  const [steps, setSteps] = useState<Step[]>(() => start.steps.map((item, index) => ({ ...item, key: `${index}` })));
  const added = useRef(0);
  const [attempted, setAttempted] = useState(false);
  /** 發布時被拒的案例；改選後提示就消失。 */
  const [rejectedCase, setRejectedCase] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  // key 只供畫面使用，不送出
  const content: ServicesPage = {
    ...fields,
    concerns: concerns.map(({ text, serviceId }) => ({ text, serviceId })),
    steps: steps.map(({ title, description }) => ({ title, description })),
  };
  const { services } = content;
  const state = useDraft({
    url: "/api/page-drafts/services", content, draft, publicRevision,
    // initial 由伺服器端產生，發布後重新讀取才能比對下一次的變更
    onPublicChanged: () => router.refresh(),
  });

  const problems = findServicesProblems(content);
  const errors = attempted ? new Map(problems.map(({ field, message }) => [field, message])) : NO_ERRORS;
  const update = (patch: Partial<ServicesPage>) => setFields((previous) => ({ ...previous, ...patch }));
  const publishedIds = new Set(initial.services.map(({ id }) => id));
  const newKey = () => `new-${added.current++}`;

  /** 新增後移到第一個輸入框，移除後移到新增按鈕，鍵盤使用者才不會回到頁面開頭。 */
  function changeThenFocus(change: () => void, id: string) {
    flushSync(change);
    focusField(id);
  }

  async function addService() {
    setAddError(null);
    try {
      const id = await requestServiceId();
      changeThenFocus(() => setFields((previous) => ({
        ...previous, services: [...previous.services, { id, name: "", summary: "", items: [], enabled: true }],
      })), `service-${id}-name`);
    } catch (error) {
      setAddError(requestErrorMessage(error, "無法新增服務"));
    }
  }

  function handleRejected(code: string) {
    if (code !== FEATURED_CASE_CODE) return;
    setRejectedCase(fields.caseId);
    focusField(CASE_FIELD);
  }

  function validate() {
    setAttempted(problems.length > 0);
    if (problems.length > 0) focusField(problems[0].field);
    return problems.length === 0;
  }

  return (
    <FixedPageFrame page="services" heading="服務項目" draft={state} canPublish={canPublish} validate={validate}
      publishWarning={describePublish(initial, content)} onRejected={handleRejected}
      main={
        <fieldset disabled={!state.hydrated} className={TOUCH}>
          <TextField id="services-title" label="標題" value={fields.title} maxLength={SERVICES_LIMITS.title} errors={errors}
            placeholder="服務項目" onChange={(title) => update({ title })} />
          <TextField id="services-intro" label="說明" rows={3} value={fields.intro} maxLength={SERVICES_LIMITS.intro} errors={errors}
            placeholder="顯示在標題下方，留空時不顯示" onChange={(intro) => update({ intro })} />

          <ListSection title="你的困擾" description="訪客點選後會移到對應的服務；沒有內容時不顯示這個區塊。" add={
            <Button id="concerns-add" type="button" variant="secondary" disabled={concerns.length >= SERVICES_LIMITS.concerns}
              onClick={() => changeThenFocus(() => setConcerns([...concerns, { key: newKey(), text: "", serviceId: "" }]), `concern-${concerns.length}-text`)}>
              新增困擾
            </Button>
          }>
            {concerns.map(({ key }, index) => (
              <ConcernRow key={key} concerns={concerns} index={index} services={services} errors={errors} onChange={setConcerns}
                onRemove={() => changeThenFocus(() => setConcerns(concerns.filter((item) => item.key !== key)), "concerns-add")} />
            ))}
          </ListSection>

          <ListSection title="服務" description="發布過的服務不能刪除，不再提供時取消「上架」，資料會保留，之後可以重新上架。" add={
            <>
              {addError && <AdminFeedback tone="error" message={addError} />}
              <Button id="services-add" type="button" variant="secondary" disabled={services.length >= SERVICES_LIMITS.services} onClick={addService}>
                新增服務
              </Button>
            </>
          }>
            {services.map(({ id }, index) => (
              <ServiceRow key={id} services={services} index={index} published={publishedIds.has(id)} errors={errors}
                onChange={(next) => update({ services: next })}
                onRemove={() => changeThenFocus(() => update({ services: services.filter((item) => item.id !== id) }), "services-add")} />
            ))}
          </ListSection>

          <section aria-label="案例" className="space-y-3 admin-card p-5 text-sm">
            <h2 className="text-lg font-semibold text-primary">案例</h2>
            <CaseChoice {...choices} id={CASE_FIELD} error={rejectedCase === fields.caseId ? CASE_REJECTED : null}
              caseId={fields.caseId} onChange={(caseId) => update({ caseId })} />
          </section>

          <ListSection title="合作流程" description="沒有內容時不顯示這個區塊。" add={
            <Button id="steps-add" type="button" variant="secondary" disabled={steps.length >= SERVICES_LIMITS.steps}
              onClick={() => changeThenFocus(() => setSteps([...steps, { key: newKey(), title: "", description: "" }]), `step-${steps.length}-title`)}>
              新增步驟
            </Button>
          }>
            {steps.map(({ key }, index) => (
              <StepRow key={key} steps={steps} index={index} errors={errors} onChange={setSteps}
                onRemove={() => changeThenFocus(() => setSteps(steps.filter((item) => item.key !== key)), "steps-add")} />
            ))}
          </ListSection>
        </fieldset>
      }
      settings={
        <fieldset disabled={!state.hydrated} className={TOUCH}>
          <ServicesSettings value={fields} errors={errors} onChange={update} />
        </fieldset>
      }
    />
  );
}
