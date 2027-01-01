import { DomUtils, parseDocument } from "htmlparser2";
import { resolveCaseCover } from "@/modules/posts/client";
import { captionImages, figcaptionOf, imageBlock, isWhitespace, serializeHtml, type Image } from "./image-captions";

type Document = ReturnType<typeof parseDocument>;
type Node = Document["children"][number];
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

/** 節點之前最近的頂層二級標題。 */
function headingBefore(node: Node) {
  for (let current = node.prev; current; current = current.prev) {
    if (current.type === "tag" && current.name === "h2") return current;
  }
  return null;
}

/** 標題到下一個二級標題之間只剩空白。 */
function hasEmptyBody(heading: Image) {
  for (let node = heading.next; node; node = node.next) {
    if (node.type === "tag" && node.name === "h2") return true;
    if (!isWhitespace(node)) return false;
  }
  return true;
}

function extractFirstFigure(document: Document) {
  const image = firstVisibleImage(document);
  if (!image) return null;

  const target = imageBlock(image);
  let top: Node = target;
  while (top.parent?.type === "tag") top = top.parent;
  const heading = headingBefore(top);

  const caption = figcaptionOf(target);
  const figure: { html: string; caption: string; headingHtml?: string } = {
    html: serializeHtml(target),
    caption: caption ? DomUtils.textContent(caption).trim() : "",
  };
  let parent = target.parent;
  DomUtils.removeElement(target);
  while (parent?.type === "tag" && parent.children.every(isWhitespace)) {
    const next = parent.parent;
    DomUtils.removeElement(parent);
    parent = next;
  }
  // 這一段只有圖時，標題跟著圖走，錨點才不會指向空段落
  if (heading && hasEmptyBody(heading)) {
    figure.headingHtml = serializeHtml(heading);
    DomUtils.removeElement(heading);
  }
  return figure;
}

/** 輸入為已消毒、已補目錄錨點的內文。標題保留完整標籤。 */
export function splitContent(html: string, { extractFigure = false } = {}) {
  const document = parseDocument(html);
  captionImages(document);
  const figure = extractFigure ? extractFirstFigure(document) : null;
  const sections: Section[] = [];
  let lead = "";
  for (const node of document.children) {
    const serialized = serializeHtml(node);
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
