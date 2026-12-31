import { DomUtils, parseDocument } from "htmlparser2";
import { resolveCaseCover } from "@/modules/posts/client";

type Document = ReturnType<typeof parseDocument>;
type Section = { id: string; headingHtml: string; bodyHtml: string };

function firstVisibleImage(document: Document) {
  const images = DomUtils.getElementsByTagName("img", document);
  if (!images.length) return null;
  // 同網址、同替代文字的圖片仍可能只有一張可見。只在副本用序號標記，交給案例封面規則選圖。
  const copy = document.cloneNode(true);
  DomUtils.getElementsByTagName("img", copy).forEach((image, index) => {
    image.attribs.alt = String(index);
  });
  const cover = resolveCaseCover({ content: DomUtils.getOuterHTML(copy) });
  return cover ? images[Number(cover.alt)] : null;
}

function isWhitespace(node: Document["children"][number]) {
  return node.type === "text" && !node.data.trim();
}

function extractFirstFigure(document: Document) {
  const image = firstVisibleImage(document);
  if (!image) return null;

  let target = image;
  let alone = true;
  for (let child = image; child.parent?.type === "tag"; child = child.parent) {
    const parent = child.parent;
    alone &&= parent.children.every(node => node === child || isWhitespace(node));
    if (parent.name === "figure" || (alone && parent.name === "p")) target = parent;
  }

  const caption = DomUtils.getElementsByTagName("figcaption", target)[0];
  const figure = {
    html: DomUtils.getOuterHTML(target),
    caption: caption ? DomUtils.textContent(caption).trim() : (image.attribs.alt ?? "").trim(),
  };
  let parent = target.parent;
  DomUtils.removeElement(target);
  while (parent?.type === "tag" && parent.children.every(isWhitespace)) {
    const next = parent.parent;
    DomUtils.removeElement(parent);
    parent = next;
  }
  return figure;
}

/** 輸入為已消毒、已補目錄錨點的內文。標題保留完整標籤。 */
export function splitContent(html: string, { extractFigure = false } = {}) {
  const document = parseDocument(html);
  const figure = extractFigure ? extractFirstFigure(document) : null;
  const sections: Section[] = [];
  let lead = "";
  for (const node of document.children) {
    const serialized = DomUtils.getOuterHTML(node);
    if (node.type === "tag" && node.name === "h2") {
      sections.push({ id: node.attribs.id ?? "", headingHtml: serialized, bodyHtml: "" });
    } else if (sections.length) {
      sections[sections.length - 1].bodyHtml += serialized;
    } else {
      lead += serialized;
    }
  }
  return { lead, figure, sections };
}
