import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiSuccess, parseApiResponse } from "@/lib/api-client";
import { isSiteImage } from "@/lib/frontend/site-identity";
import type { UploadListItemDto } from "@/modules/media/presentation/dto";
import { CoverUploader } from "../post-form/cover-uploader";

type Library = { items: UploadListItemDto[]; page: number; totalPages: number };

/** 首頁圖片可從媒體庫挑選或直接填入站內網址。 */
export function SectionImage({ name, value, onChange }: { name: string; value: string; onChange: (url: string) => void }) {
  const [library, setLibrary] = useState<Library>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  /** 每次只載入一頁可供選取的圖片。 */
  async function load(page: number) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/uploads?type=image%2F&pageSize=12&page=${page}`);
      const json = await parseApiResponse<Library>(res);
      if (!isApiSuccess(res, json)) throw new Error(getApiErrorMessage(json, "無法讀取媒體庫"));
      setLibrary(json.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "無法讀取媒體庫");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* 草稿可能由他人填入站外網址，開啟編輯畫面不可因此對外請求 */}
      <CoverUploader coverImage={value} onCoverChange={onChange} onError={setError} showPreview={isSiteImage(value)} />
      <label>站內圖片網址<input aria-label={name + "圖片網址"} value={value} onChange={e => onChange(e.target.value)} /></label>
      <fieldset disabled={loading} className="space-y-2">
        <Button type="button" variant="secondary" aria-expanded={!!library} onClick={() => library ? setLibrary(undefined) : load(1)}>
          {library ? "關閉媒體庫" : "從媒體庫選擇"}
        </Button>
        {library && <>
          {!library.items.length && <p>媒體庫尚無圖片</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {library.items.map(item => (
              <button type="button" key={item.id} className="overflow-hidden rounded-lg border border-line p-2"
                onClick={() => { onChange(item.src); setLibrary(undefined); }}>
                <Image unoptimized src={item.src} alt="" width={160} height={90} className="aspect-video w-full object-cover" />
                <span className="block truncate">{item.originalName}</span>
              </button>
            ))}
          </div>
          {library.page > 1 && <Button variant="secondary" type="button" onClick={() => load(library.page - 1)}>上一頁</Button>}
          {library.page < library.totalPages && <Button variant="secondary" type="button" onClick={() => load(library.page + 1)}>下一頁</Button>}
        </>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
