"use client";

import { useEffect, useState } from "react";

/** 停止變動一段時間後才給新文字；放進 live 區時，逐字輸入不會連續播報。 */
export function useDelayedText(text: string, delay = 700) {
  const [delayed, setDelayed] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(text), delay);
    return () => clearTimeout(timer);
  }, [text, delay]);
  return delayed;
}
