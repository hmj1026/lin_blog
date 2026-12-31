import { fillAddedFields, type Homepage, type HomeSection, type HomeSectionKey } from "./homepage";
import { defaultArrangement, type SectionExtras } from "./layout-content";

type Copy = Pick<HomeSection, "title" | "description" | "links">;

/** 共用區塊空白欄位的建議文案。 */
const SECTION_COPY: Partial<Record<HomeSectionKey, Copy>> = {
  hero: {
    title: "讓知識成為靈感，\n讓靈感成為行動。",
    description: "從真實工作出發，分享行銷觀點、實務經驗與持續學習的方法。",
    links: [{ label: "看最新文章", href: "/blog" }, { label: "了解服務項目", href: "/services" }],
  },
  featured: { title: "先從這幾篇開始", description: "值得帶回工作現場的行銷觀點", links: [{ label: "所有文章", href: "/blog" }] },
  cases: { title: "實戰案例", description: "", links: [{ label: "所有案例", href: "" }] },
  about: {
    title: "嗨，我是 Sing。",
    description: "10 年以上行銷實務經驗，從學習、實作到驗證，分享真正能運用的知識。",
    links: [{ label: "認識我", href: "/about" }],
  },
  life: { title: "生活靈感", description: "工作之外，記錄值得收藏的生活片刻。", links: [] },
};

const EXTRAS: Required<Pick<SectionExtras, "services" | "cta">> = {
  services: {
    eyebrow: "", title: "我能幫你處理的事", description: "先釐清問題，再選工具。",
    links: [{ label: "服務內容與流程", href: "/services" }], serviceIds: [],
  },
  cta: {
    eyebrow: "", title: "有想解決的行銷問題嗎？", description: "簡單說明現況就好，我會先看問題再回覆。",
    links: [{ label: "聊聊你的情況", href: "/contact" }],
  },
};

/** 逐欄補上空白的標題、說明與連結；已有內容的欄位保留。 */
function fillBlank<T extends Copy>(current: T, copy: Copy): T {
  return {
    ...current,
    title: current.title.trim() ? current.title : copy.title,
    description: current.description.trim() ? current.description : copy.description,
    links: current.links.length ? current.links : copy.links,
  };
}

/**
 * 由目前公開的首頁內容產生 V9 草稿建議值：現有文字與已設定的 V9 內容優先，不含圖片。
 * 只產生內容，不寫入資料庫。
 */
export function suggestV9Homepage(current: Homepage): Homepage {
  const content = fillAddedFields(current);
  return {
    ...content,
    layout: "V9",
    arrangements: { V9: defaultArrangement("V9"), ...content.arrangements },
    sectionExtras: {
      ...content.sectionExtras,
      services: fillBlank(content.sectionExtras?.services ?? EXTRAS.services, EXTRAS.services),
      cta: fillBlank(content.sectionExtras?.cta ?? EXTRAS.cta, EXTRAS.cta),
    },
    sections: content.sections.map((section) => {
      const copy = SECTION_COPY[section.key];
      return copy ? fillBlank(section, copy) : section;
    }),
    // 兩頁在導覽上會同名，V9 以合作聯絡頁作為入口
    navItems: content.navItems.map((item) => {
      if (item.key === "contact") return { ...item, label: "合作邀約" };
      return item.key === "collaboration" ? { ...item, enabled: false } : item;
    }),
  };
}
