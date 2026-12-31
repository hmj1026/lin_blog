import type { splitContent } from "@/lib/utils/split-content";

/** 依 H2 分段的內文；H2 之前的內容照常顯示。分段本身就是索引，不另附目錄。內容須是已消毒的 HTML。 */
export function Sections({ lead, sections }: Pick<ReturnType<typeof splitContent>, "lead" | "sections">) {
  return (
    <div className="v9-sections">
      {lead.trim() && <div className="wysiwyg" dangerouslySetInnerHTML={{ __html: lead }} />}
      {sections.map(({ id, headingHtml, bodyHtml }, index) => (
        <section key={id || index} className="v9-cs">
          <div className="wysiwyg" dangerouslySetInnerHTML={{ __html: headingHtml }} />
          <div className="wysiwyg" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
        </section>
      ))}
    </div>
  );
}
