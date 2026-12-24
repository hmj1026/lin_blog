"use client";

import { createContext, useContext } from "react";

const UploadPermission = createContext(false);

/** 後台版面一律掛載；只改值，不可依條件掛載，否則整頁會重新掛載。 */
export function UploadPermissionProvider({ canUpload, children }: { canUpload: boolean; children: React.ReactNode }) {
  return <UploadPermission.Provider value={canUpload}>{children}</UploadPermission.Provider>;
}

/** 是否有 uploads:write；只決定畫面，API 另行檢查。 */
export const useCanUpload = () => useContext(UploadPermission);
