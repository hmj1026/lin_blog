import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { isSiteImage } from "@/lib/frontend/site-identity";
import { recommendedSize, type ImagePurpose } from "@/lib/media/image-purposes";
import type { PreviewView } from "@/lib/preview-selection";
import {
  ARRANGEMENT_DECLARATIONS, placementLabel, PLACEMENTS, type Placement,
} from "@/modules/site-appearance/client";
import { CoverUploader } from "../post-form/cover-uploader";
import { CENTER, FocusPicker } from "./focus-picker";

export type Service = { id: string; name: string };

type Position = { key: string; name: string; hint: string; purpose: ImagePurpose; view?: PreviewView; closed?: boolean };

const header = (hint: string, view: PreviewView) => ({ hint, view, purpose: "placementHeader" as const });
const DETAILS: Record<keyof typeof PLACEMENTS, Omit<Position, "key" | "name">> = {
  "blog-header": header("閱讀或整理筆記，左側留白放標題", "blog"),
  "services-header": header("工作情境，左側留白放標題", "services"),
  "cases-header": header("和客戶合作的現場，左側留白放標題", "cases"),
  "tools-header": { hint: "桌面或工具情境，左側留白放標題", purpose: "placementHeader" },
  "contact-header": header("看向鏡頭的照片，左側留白放標題", "contact"),
  life: { hint: "日常照片", view: "home", purpose: "placementCard" },
  cta: { hint: "人物照，左側留白放文字", view: "home", purpose: "placementHeader" },
};
const CLOSED = new Set(Object.values(ARRANGEMENT_DECLARATIONS).flatMap(({ closedPlacements }) => closedPlacements));
const SERVICE = { hint: "這項服務的工作畫面", view: "services" as const, purpose: "placementCard" as const };

const EMPTY: Placement = { image: "", alt: "", focus: CENTER };

/**
 * 開放中的固定位置與公開的服務；另外列出看不到卻會擋住發布的圖片（已刪除、缺替代文字或位置未開放），讓人可以移除。
 * 補列過的位置（kept）在圖片移除前持續列出，否則填完替代文字欄位就消失。
 */
function positionsOf(
  placements: Record<string, Placement>, services: Service[], missing: Set<string>, kept: ReadonlySet<string>,
): Position[] {
  const listed: Position[] = [
    ...(Object.keys(PLACEMENTS) as Array<keyof typeof PLACEMENTS>).filter((key) => !CLOSED.has(key))
      .map((key) => ({ key, name: PLACEMENTS[key], ...DETAILS[key] })),
    ...services.map(({ id, name }) => ({ key: `service:${id}`, name: `服務圖片：${name}`, ...SERVICE })),
  ];
  const known = new Set(listed.map(({ key }) => key));
  const blocking = Object.entries(placements)
    .filter(([key, { image, alt }]) => !known.has(key) && image && (kept.has(key) || missing.has(image) || !alt || CLOSED.has(key)))
    .map(([key], index): Position => ({
      key,
      name: key.startsWith("service:") ? `服務圖片（已下架的服務）${index ? ` ${index + 1}` : ""}` : placementLabel(key),
      hint: "前台不顯示這個位置，圖片有問題時仍會擋住發布。",
      purpose: key.startsWith("service:") ? "placementCard" : "placementHeader",
      closed: CLOSED.has(key),
    }));
  return [...listed, ...blocking];
}

function PlacementCard({ position, placement, missing, onChange, onLocate }: {
  position: Position;
  placement: Placement;
  missing: boolean;
  onChange: (placement: Placement) => void;
  onLocate: (view: PreviewView) => void;
}) {
  const { key, name, hint, purpose, view, closed } = position;
  const { image, alt, focus } = placement;
  const [error, setError] = useState("");
  const altInput = useRef<HTMLInputElement>(null);
  const problem = !image ? "" : closed ? "這個位置還不能使用，請移除圖片" : missing ? "圖片已不存在，請重新選圖或移除" : "";

  // 瀏覽器預設訊息看不出問題是空白
  const invalid = problem || (image && !alt.trim() ? "請填寫替代文字（不能只有空白）" : "");
  // 讓發布前的欄位檢查找得到這張圖片
  useEffect(() => altInput.current?.setCustomValidity(invalid), [invalid]);

  const pick = (next: string, nextAlt: string) => onChange({ image: next, alt: next ? nextAlt : "", focus: CENTER });

  return (
    <div role="group" aria-label={name} data-placement-card={key} className="space-y-3 admin-card p-4">
      <h3 className="text-base font-semibold">{name}</h3>
      <p className="text-base-300">{hint.replace(/。$/, "")}。{recommendedSize(purpose)}。</p>
      {problem && <p className="text-danger">{problem}{missing ? "（可能已從媒體庫刪除）。" : "。"}</p>}
      {!image && <p className="rounded-lg border border-dashed border-control p-4 text-base-300">還沒放圖，前台改用不含圖片的版面。</p>}
      <CoverUploader compact purpose={purpose} label={name} coverImage={image} showPreview={false} onError={setError}
        onCoverChange={(next, change) => (change?.sameImage ? onChange({ ...placement, image: next }) : pick(next, ""))}
        onPick={(picked) => pick(picked.src, picked.alt)}
        actions={view && (
          <Button type="button" size="sm" variant="secondary" aria-label={`看位置：${name}`} onClick={() => onLocate(view)}>看位置</Button>
        )} />
      {error && <p role="alert" className="text-danger">{error}</p>}
      {image && (
        <>
          <label>替代文字
            <input ref={altInput} required pattern=".*\S.*" maxLength={120} value={alt} aria-invalid={Boolean(problem) || !alt.trim()}
              onChange={(event) => onChange({ ...placement, alt: event.target.value })} />
          </label>
          <FocusPicker name={name} image={!missing && isSiteImage(image) ? image : undefined} focus={focus}
            onChange={(next) => onChange({ ...placement, focus: next })} />
        </>
      )}
    </div>
  );
}

/** 版面圖片頁籤。版型不支援時內容照樣保留與編輯。 */
export function PlacementFields({
  placements, services, unpublishedServices, missingImages, layoutName, supported, supportedNames, onChange, onLocate,
}: {
  placements: Record<string, Placement>;
  services: Service[];
  unpublishedServices: string[];
  missingImages: string[];
  /** 草稿選用版型的名稱，以及它是否顯示版面圖片。 */
  layoutName: string;
  supported: boolean;
  /** 會顯示版面圖片的可選版型。 */
  supportedNames: string[];
  onChange: (key: string, placement: Placement) => void;
  onLocate: (view: PreviewView, key: string) => void;
}) {
  const missing = new Set(missingImages);
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  const positions = positionsOf(placements, services, missing, kept);
  const added = positions.filter(({ key }) => !kept.has(key) && placements[key]?.image);
  if (added.length) setKept(new Set([...kept, ...added.map(({ key }) => key)]));
  return (
    <div className="space-y-4">
      <p>換好圖片後按「發布」，前台才會更新。</p>
      {supported ? <p>目前版型「{layoutName}」會顯示這些圖片。</p> : (
        <p className="text-warning">{supportedNames.length
          ? `目前版型「${layoutName}」不顯示這些圖片；支援的版型：${supportedNames.join("、")}。已放的圖片仍會保留。`
          : "目前沒有任何版型會顯示版面圖片，發布後訪客看不到變化。已放的圖片仍會保留。"}</p>
      )}
      {positions.map((position) => {
        const placement = { ...EMPTY, ...placements[position.key] };
        return (
          <PlacementCard key={position.key} position={position} placement={placement} missing={missing.has(placement.image)}
            onChange={(next) => onChange(position.key, next)} onLocate={(view) => onLocate(view, position.key)} />
        );
      })}
      {unpublishedServices.length > 0 ? (
        <p className="text-base-300">{unpublishedServices.map((name) => `「${name}」`).join("")}尚未公開，發布服務項目後才能放圖。</p>
      ) : !services.length && <p className="text-base-300">目前沒有公開的服務，發布服務項目後才能放圖。</p>}
    </div>
  );
}
