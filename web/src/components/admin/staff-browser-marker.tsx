"use client";

import { useEffect } from "react";
import { markStaffBrowser } from "@/lib/tracking-marker";

/** 放在後台版面：之後瀏覽前台不計入第三方流量統計。 */
export function StaffBrowserMarker() {
  useEffect(() => { markStaffBrowser(); }, []);
  return null;
}
