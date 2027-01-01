import { prepareForRender } from "@/lib/content-pipeline";
import { calculatorDefinitions, isCalculatorKey, type ToolContent } from "@/modules/tools/client";

function KindContent({ tool }: { tool: ToolContent }) {
  switch (tool.kind) {
    case "CHECKLIST":
      return (
        <ul className="list-disc space-y-2 pl-5">
          {tool.content.items.map((item) => (
            <li key={item.id}>{item.text}{item.important && "（重要）"}</li>
          ))}
        </ul>
      );
    case "PROMPTS":
      return tool.content.prompts.map((prompt) => (
        <section key={prompt.id} className="space-y-2">
          <h2 className="text-xl font-semibold">{prompt.title}</h2>
          <p>{prompt.when}</p>
          <p className="whitespace-pre-wrap break-words">{prompt.text}</p>
        </section>
      ));
    case "ARTICLE":
      return (
        <div className="wysiwyg" dangerouslySetInnerHTML={{ __html: prepareForRender(tool.content.html, false).html }} />
      );
    case "DOWNLOAD":
      return (
        <section className="space-y-2">
          <p className="whitespace-pre-wrap">{tool.content.text}</p>
          <p className="break-all">{tool.content.url}</p>
        </section>
      );
    case "CALCULATOR": {
      if (!isCalculatorKey(tool.calculatorKey)) return null;
      return calculatorDefinitions[tool.calculatorKey].fields.map((field) => (
        <p key={field.key}>{field.label}：{tool.content.defaults[field.key] ?? ""} {field.unit}</p>
      ));
    }
  }
}

/** 預覽的內容區；前台範本完成後由它取代。 */
export function ToolPreviewContent({ tool }: { tool: ToolContent }) {
  const { name, summary, whenToUse } = tool.content;
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-12">
      <p>工具預覽</p>
      <h1 className="break-words text-3xl font-bold">{name}</h1>
      <p className="whitespace-pre-wrap">{summary}</p>
      <p className="whitespace-pre-wrap">{whenToUse}</p>
      <KindContent tool={tool} />
    </main>
  );
}
