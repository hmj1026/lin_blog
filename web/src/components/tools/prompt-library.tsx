"use client";

import { useState } from "react";
import { PlainButton } from "@/components/ui/button";
import type { PublicTool } from "@/modules/tools/client";

type Prompts = Extract<PublicTool, { kind: "PROMPTS" }>["content"]["prompts"];
export function PromptLibrary({ prompts }: { prompts: Prompts }) {
  const [result, setResult] = useState<{ id: string; message: string } | null>(null);
  async function copy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setResult({ id, message: "已複製指令。" });
    } catch {
      setResult({ id, message: "無法複製，請手動選取指令文字並複製。" });
    }
  }
  return (
    <div className="tool-prompt-library">
      {prompts.map((item) => (
        <section className="tool-prompt" key={item.id}>
          <h3>{item.title}</h3>
          {item.when.trim() && <p className="tool-preserve-text">什麼時候用：{item.when}</p>}
          <p className="tool-prompt-text tool-preserve-text">{item.text}</p>
          <PlainButton type="button" onClick={() => copy(item.id, item.text)}>複製指令</PlainButton>
          <p aria-live="polite">{result?.id === item.id ? result.message : ""}</p>
        </section>
      ))}
    </div>
  );
}
