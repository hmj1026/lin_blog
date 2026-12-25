"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/hooks/use-hydrated";
import { getApiErrorMessage, isApiSuccess, parseApiResponse, requestErrorMessage } from "@/lib/api-client";

/** 清單上的還原操作；完成後重新讀取清單與未讀數。 */
export function InquiryRestoreButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const hydrated = useHydrated();

  async function restore() {
    setError(null);
    try {
      const response = await fetch(`/api/admin/inquiries/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ restore: true }),
      });
      const json = await parseApiResponse(response);
      if (!isApiSuccess(response, json)) throw new Error(getApiErrorMessage(json, "還原失敗"));
      router.refresh();
    } catch (failure) {
      setError(requestErrorMessage(failure, "還原失敗"));
    }
  }

  return (
    <>
      <Button type="button" size="sm" variant="secondary" disabled={!hydrated} aria-label={`還原 ${name} 的聯絡`} onClick={() => restore()}>還原</Button>
      {error ? <span role="alert" className="block text-sm text-danger">{error}</span> : null}
    </>
  );
}
