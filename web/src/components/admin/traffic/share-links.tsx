"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/** 複製帶來源標記的分享連結；瀏覽器拒絕存取剪貼簿時顯示網址供手動複製。 */
export function ShareLinks({ links }: { links: Array<{ name: string; url: string }> }) {
  const [message, setMessage] = useState("");

  async function copy({ name, url }: { name: string; url: string }) {
    try {
      await navigator.clipboard.writeText(url);
      setMessage(`已複製 ${name} 分享連結：${url}`);
    } catch {
      setMessage(`無法自動複製，請手動選取：${url}`);
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {links.map((link) => <Button key={link.name} variant="secondary" size="sm" onClick={() => copy(link)}>複製 {link.name} 連結</Button>)}
      </div>
      <p role="status" className="mt-2 break-all text-sm text-base-300">{message}</p>
    </>
  );
}
