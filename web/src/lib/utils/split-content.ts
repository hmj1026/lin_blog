import { DomUtils, parseDocument } from "htmlparser2";
import { hasImageWidth } from "@/lib/media/image-widths";
import { resolveCaseCover } from "@/modules/posts/client";
import { captionImages, figcaptionOf, imageBlock, isWhitespace, serializeHtml, type Image } from "./image-captions";

type Document = ReturnType<typeof parseDocument>;
type Node = Document["children"][number];
type Section = { id: string; headingHtml: string; bodyHtml: string };

const figureSizes = "(min-width: 1208px) 1160px, (min-width: 641px) calc(100vw - 48px), calc(100vw - 28px)";
const bodySizes = "(min-width: 1208px) 796px, (min-width: 861px) calc(100vw - 412px), (min-width: 641px) calc(100vw - 280px), calc(100vw - 40px)";
const leadSizes = "(min-width: 768px) 720px, (min-width: 641px) calc(100vw - 48px), calc(100vw - 40px)";

function setImageSizes(node: Node, sizes: string) {
  for (const image of DomUtils.getElementsByTagName("img", node)) {
    if (image.attribs.sizes !== undefined && !hasImageWidth(image.attribs.width)) {
      image.attribs.sizes = sizes;
    }
  }
}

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

/** 空白文字，或只有換行與空白（含 &nbsp;）的段落；編輯器會在圖片後留下空段落。 */
function isBlank(node: Node) {
  return isWhitespace(node) || (node.type === "tag" && node.name === "p"
    && node.children.every((child) => isWhitespace(child) || (child.type === "tag" && child.name === "br")));
}

/** 標題到下一個二級標題之間只剩空白時回傳這些節點，否則回傳 null。 */
function emptyBody(heading: Image) {
  const nodes: Node[] = [];
  for (let node = heading.next; node; node = node.next) {
    if (node.type === "tag" && node.name === "h2") break;
    if (!isBlank(node)) return null;
    nodes.push(node);
  }
  return nodes;
}

function extractFirstFigure(document: Document) {
  const image = firstVisibleImage(document);
  if (!image) return null;

  const target = imageBlock(image);
  let top: Node = target;
  while (top.parent?.type === "tag") top = top.parent;
  const heading = headingBefore(top);

  const caption = figcaptionOf(target);
  setImageSizes(target, figureSizes);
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
  const blanks = heading && emptyBody(heading);
  if (heading && blanks) {
    figure.headingHtml = serializeHtml(heading);
    [heading, ...blanks].forEach((node) => DomUtils.removeElement(node));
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
    if (!(node.type === "tag" && node.name === "h2")) setImageSizes(node, sections.length ? bodySizes : leadSizes);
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
