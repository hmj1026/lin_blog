"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { readContactReceipt } from "@/lib/contact-receipt";

const subscribe = () => () => {};

/** 剛送出聯絡的人看到站方的成功訊息；直接開啟這一頁的人不會看到「已收到」。 */
export function ContactReceipt() {
  // 伺服器與 hydration 期間為 undefined，還不知道有沒有送出
  const message = useSyncExternalStore<string | null | undefined>(subscribe, readContactReceipt, () => undefined);

  const statusRef = useRef<HTMLParagraphElement>(null);
  // 剛載入就出現的文字不一定會被朗讀，移動焦點讓螢幕閱讀器使用者知道已送出
  useEffect(() => {
    if (message) statusRef.current?.focus();
  }, [message]);

  return (
    <>
      <h1 className="font-display text-4xl text-primary dark:text-amber-100">{message ? "謝謝你的來信" : "合作聯絡"}</h1>
      <p ref={statusRef} role="status" tabIndex={-1} className="whitespace-pre-line text-primary">
        {message === null ? "這裡沒有剛送出的聯絡。" : message}
      </p>
      {message === undefined ? null : (
        <p className="flex flex-wrap gap-x-6">
          <Link href="/" className="inline-flex min-h-11 items-center underline underline-offset-4">回到首頁</Link>
          {message === null ? <Link href="/contact" className="inline-flex min-h-11 items-center underline underline-offset-4">前往合作聯絡</Link> : null}
        </p>
      )}
    </>
  );
}
