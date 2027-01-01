import { DomUtils, parseDocument } from "htmlparser2";

type Document = ReturnType<typeof parseDocument>;
type Node = Document["children"][number];
export type Image = ReturnType<typeof DomUtils.getElementsByTagName>[number];

export function isWhitespace(node: Node) {
  return node.type === "text" && !node.data.trim();
}

/** 代表這張圖的最外層元素：所在的 figure，或只包著它（含手機版的 picture）的連結與段落。 */
export function imageBlock(image: Image) {
  let target = image.parent?.type === "tag" && image.parent.name === "picture" ? image.parent : image;
  let alone = true;
  for (let child = target; child.parent?.type === "tag"; child = child.parent) {
    const parent = child.parent;
    alone &&= parent.children.every(node => node === child || isWhitespace(node));
    if (parent.name === "figure" || (alone && parent.name === "p")) target = parent;
  }
  return target;
}

export const figcaptionOf = (block: Image) => DomUtils.getElementsByTagName("figcaption", block)[0];

/**
 * 一般模式的內文不保留 figure／figcaption，圖說寫在圖片的 title：單獨成段的圖片改成帶圖說的 figure，
 * 並移除 title，避免朗讀兩次。已有 figcaption 時以它為準；與文字混排的圖片不變。不以替代文字代替圖說。
 */
export function captionImages(document: Document) {
  let changed = false;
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
    changed = true;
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
  return changed;
}

/** 中文等非 ASCII 字元不轉成數字實體；`<`、`&` 與屬性中的引號仍跳脫。 */
export const serializeHtml = (node: Node | Document) => DomUtils.getOuterHTML(node, { encodeEntities: "utf8" });

/** 只重寫加了圖說的頂層區塊，其餘沿用原文。 */
export function addImageCaptions(html: string) {
  if (!html.includes("title=")) return html;
  let result = "";
  let copiedTo = 0;
  for (const node of parseDocument(html, { withStartIndices: true, withEndIndices: true }).children) {
    if (node.type !== "tag") continue;
    const start = node.startIndex!;
    const end = node.endIndex! + 1;
    const fragment = parseDocument(html.slice(start, end));
    if (!captionImages(fragment)) continue;
    result += html.slice(copiedTo, start) + serializeHtml(fragment);
    copiedTo = end;
  }
  return result + html.slice(copiedTo);
}
