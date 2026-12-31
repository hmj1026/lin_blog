import { DomUtils, parseDocument } from "htmlparser2";
import { resolveCaseCover } from "@/modules/posts/client";

type Document = ReturnType<typeof parseDocument>;
type Node = Document["children"][number];
type Image = ReturnType<typeof DomUtils.getElementsByTagName>[number];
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

function isWhitespace(node: Node) {
  return node.type === "text" && !node.data.trim();
}

/** 代表這張圖的最外層元素：所在的 figure，或只包著它的連結與段落。 */
function imageBlock(image: Image) {
  let target = image;
  let alone = true;
  for (let child = image; child.parent?.type === "tag"; child = child.parent) {
    const parent = child.parent;
    alone &&= parent.children.every(node => node === child || isWhitespace(node));
    if (parent.name === "figure" || (alone && parent.name === "p")) target = parent;
  }
  return target;
}

const figcaptionOf = (block: Image) => DomUtils.getElementsByTagName("figcaption", block)[0];

/**
 * 一般模式的內文不保留 figure／figcaption，圖說寫在圖片的 title：單獨成段的圖片改成帶圖說的 figure，
 * 並移除 title，避免朗讀兩次。已有 figcaption 時以它為準；與文字混排的圖片不變。不以替代文字代替圖說。
 */
function captionImages(document: Document) {
  for (const image of DomUtils.getElementsByTagName("img", document)) {
    const title = image.attribs.title?.trim();
    if (!title) continue;
    let block = imageBlock(image);
    // 只包著圖的連結跟著圖走
    while (block.parent?.type === "tag" && block.parent.name === "a"
      && block.parent.children.every(node => node === block || isWhitespace(node))) block = block.parent;
    const standalone = block.name === "figure" || block.name === "p" || block.parent?.type !== "tag"
      || block.parent.children.every(node => node === block || isWhitespace(node));
    if (!standalone) continue;
    delete image.attribs.title;
    if (block.name === "figure" && figcaptionOf(block)) continue;

    const figure = parseDocument("<figure><figcaption></figcaption></figure>").children[0] as Image;
    const caption = figure.children[0] as Image;
    DomUtils.appendChild(caption, parseDocument(title.replace(/&/g, "&amp;").replace(/</g, "&lt;")).children[0]);
    if (block.name === "figure") {
      DomUtils.appendChild(block, caption);
      continue;
    }
    // 段落不能包住 figure，由 figure 取代整個段落
    DomUtils.prepend(block, figure);
    for (const child of block.name === "p" ? [...block.children] : [block]) DomUtils.prepend(caption, child);
    if (block.name === "p") DomUtils.removeElement(block);
  }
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
    html: DomUtils.getOuterHTML(target),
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
    figure.headingHtml = DomUtils.getOuterHTML(heading);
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
