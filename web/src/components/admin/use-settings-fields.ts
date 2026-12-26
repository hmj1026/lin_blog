"use client";

import { useEffect, useRef, useState } from "react";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";
import { formatTaipeiTime } from "@/lib/format";
import { useUnsavedChanges } from "./use-unsaved-changes";

/**
 * 站點設定各表單共用的編輯狀態。同一筆資料分散在多個表單，
 * 因此只送出這張表單實際改過的欄位，避免覆蓋其他表單或其他管理員剛存的內容。
 */
export function useSettingsFields<T extends object>(initial: T, options: { onSaved?: () => void } = {}) {
  type Key = keyof T & string;
  const hydrated = useHydrated();
  const [settings, setSettings] = useState(initial);
  const savedSettingsRef = useRef(initial);
  // 永遠反映最新的 settings，供儲存完成時比對「請求期間是否被再次修改」。
  const settingsRef = useRef(initial);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const [dirtyFields, setDirtyFields] = useState<Set<Key>>(new Set());
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dirty = dirtyFields.size > 0;
  const unsaved = useUnsavedChanges(dirty);

  const updateSetting = <K extends Key>(key: K, value: T[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setDirtyFields((prev) => {
      const next = new Set(prev);
      if (savedSettingsRef.current[key] === value) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  async function save() {
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const sentKeys = [...dirtyFields];
      const changed = Object.fromEntries(sentKeys.map((key) => [key, settings[key]]));
      const response = await fetch("/api/site-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changed),
      });
      const json = await parseApiResponse(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "更新站點設定失敗"));

      savedSettingsRef.current = { ...savedSettingsRef.current, ...changed };
      // 依目前輸入與剛儲存的內容重算：請求期間再改成其他值，或改回舊值，都仍是未儲存。
      const checked = new Set([...sentKeys, ...(Object.keys(settingsRef.current) as Key[])]);
      setDirtyFields(new Set([...checked].filter((key) => settingsRef.current[key] !== savedSettingsRef.current[key])));
      setMessage(`上次儲存：${formatTaipeiTime(new Date())}`);
      options.onSaved?.();
    } catch (error: unknown) {
      setError(requestErrorMessage(error, "儲存失敗"));
    } finally {
      setSaving(false);
    }
  }

  function cancelChanges() {
    setSettings(savedSettingsRef.current);
    setDirtyFields(new Set());
    setError(null);
    setMessage("已取消未儲存變更");
  }

  return {
    hydrated, settings, updateSetting, dirty, saving, message, error, setError, save, unsaved,
    /** 先確認才放棄。 */
    requestCancel: () => unsaved.requestDiscard(cancelChanges),
  };
}
