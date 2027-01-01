import { calculatorDefinitions, isCalculatorKey, type Tool } from "@/modules/tools/client";
import { TiptapEditor } from "../tiptap-editor";
import { ToolField, useProblem } from "./field";
import { SortableList } from "./sortable-list";

const promptFields = [
  { key: "title", label: "標題", max: 80 },
  { key: "when", label: "使用時機", max: 160 },
  { key: "text", label: "內容", max: 4000 },
] as const;

const replaceAt = <T,>(list: T[], index: number, change: Partial<T>) =>
  list.map((entry, i) => i === index ? { ...entry, ...change } : entry);

function ArticleSection({ html, onChange, disabled }: { html: string; onChange: (html: string) => void; disabled: boolean }) {
  const { invalid, describedBy } = useProblem("html");
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold text-primary">圖文說明</h2>
      <TiptapEditor id="tool-html" value={html} onChange={onChange} invalid={invalid} describedBy={describedBy}
        disabled={disabled} />
    </section>
  );
}

export function ContentSections({ tool, updateContent, disabled }: {
  tool: Tool;
  disabled: boolean;
  updateContent: (patch: Record<string, unknown>) => void;
}) {
  if (tool.kind === "CHECKLIST") {
    const { items } = tool.content;
    return (
      <SortableList
        items={items}
        prefix="items"
        firstField="text"
        unit="項"
        limit={50}
        title="檢查清單"
        addLabel="新增項目"
        create={() => ({ id: crypto.randomUUID(), text: "", important: false })}
        onChange={(next) => updateContent({ items: next })}
        renderItem={(item, index) => (
          <>
            <ToolField name={`items.${index}.text`} label={`第 ${index + 1} 項`} value={item.text}
              maxLength={160} onChange={(text) => updateContent({ items: replaceAt(items, index, { text }) })} />
            <label className="inline-flex min-h-11 min-w-11 items-center gap-2">
              <input type="checkbox" className="h-5 w-5" checked={item.important}
                onChange={(event) => updateContent({
                  items: replaceAt(items, index, { important: event.target.checked }),
                })} />
              重要
            </label>
          </>
        )}
      />
    );
  }
  if (tool.kind === "PROMPTS") {
    const { prompts } = tool.content;
    return (
      <SortableList
        items={prompts}
        prefix="prompts"
        firstField="title"
        unit="則"
        limit={30}
        title="指令庫"
        addLabel="新增指令"
        create={() => ({ id: crypto.randomUUID(), title: "", when: "", text: "" })}
        onChange={(next) => updateContent({ prompts: next })}
        renderItem={(item, index) => promptFields.map(({ key, label, max }) => (
          <ToolField key={key} name={`prompts.${index}.${key}`} label={`第 ${index + 1} 則${label}`}
            value={item[key]} maxLength={max} multiline={key === "text"}
            onChange={(value) => updateContent({ prompts: replaceAt(prompts, index, { [key]: value }) })} />
        ))}
      />
    );
  }
  if (tool.kind === "DOWNLOAD") {
    return (
      <>
        <ToolField name="text" label="下載說明" value={tool.content.text} maxLength={1000} multiline
          onChange={(text) => updateContent({ text })} />
        <ToolField name="url" label="下載連結" value={tool.content.url} maxLength={2000}
          onChange={(url) => updateContent({ url })} />
      </>
    );
  }
  if (tool.kind === "ARTICLE") {
    return <ArticleSection html={tool.content.html} onChange={(html) => updateContent({ html })} disabled={disabled} />;
  }
  if (tool.kind === "CALCULATOR" && isCalculatorKey(tool.calculatorKey)) {
    const { defaults } = tool.content;
    return (
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-primary">預設數字</h2>
        {calculatorDefinitions[tool.calculatorKey].fields.map((field) => (
          <ToolField
            key={field.key}
            name={`defaults.${field.key}`}
            label={`${field.label}（${field.unit}）${field.optional ? "（選填）" : ""}`}
            value={String(defaults[field.key] ?? "")}
            inputMode="decimal"
            onChange={(value) => updateContent({ defaults: { ...defaults, [field.key]: value } })}
          />
        ))}
      </section>
    );
  }
  return null;
}
