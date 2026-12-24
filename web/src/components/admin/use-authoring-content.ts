"use client";

import { useRef, useState } from "react";
import { type AuthoringMode } from "@/components/admin/post-form/mode-selector";
import { detectStrippedRichHtml } from "@/lib/utils/detect-rich-html";

/** 頁面內文與編輯模式；兩種模式各自保留內容，切回視覺編輯器會剝除格式時先確認。 */
export function useAuthoringContent(initialContent: string, initialRaw: boolean) {
  const [content, setContent] = useState(initialContent);
  const [authoringMode, setAuthoringMode] = useState<AuthoringMode>(initialRaw ? "raw" : "visual");
  const [pendingSwitchTarget, setPendingSwitchTarget] = useState<AuthoringMode | null>(null);
  const [editorVersion, setEditorVersion] = useState(0);
  const draftsRef = useRef<Record<AuthoringMode, string | null>>({
    visual: initialRaw ? null : initialContent,
    raw: initialRaw ? initialContent : null,
  });

  function performSwitch(target: AuthoringMode) {
    draftsRef.current[authoringMode] = content;
    const nextDraft = draftsRef.current[target] ?? content;
    draftsRef.current[target] = nextDraft;
    setContent(nextDraft);
    setAuthoringMode(target);
  }

  return {
    content,
    setContent,
    authoringMode,
    allowRawHtml: authoringMode === "raw",
    pendingSwitchTarget,
    /** 重設內容後遞增，讓編輯器重新掛載。 */
    editorVersion,
    switchMode(target: AuthoringMode) {
      if (target === authoringMode) return;
      if (authoringMode === "raw" && target === "visual" && detectStrippedRichHtml(content)) {
        setPendingSwitchTarget(target);
        return;
      }
      performSwitch(target);
    },
    confirmPendingSwitch() {
      if (!pendingSwitchTarget) return;
      performSwitch(pendingSwitchTarget);
      setPendingSwitchTarget(null);
    },
    cancelPendingSwitch: () => setPendingSwitchTarget(null),
    /** 回到指定的內容與模式。 */
    reset(nextContent: string, mode: AuthoringMode) {
      setContent(nextContent);
      setAuthoringMode(mode);
      draftsRef.current = { visual: null, raw: null, [mode]: nextContent };
      setPendingSwitchTarget(null);
      setEditorVersion((version) => version + 1);
    },
  };
}
