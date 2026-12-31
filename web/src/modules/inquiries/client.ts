/**
 * 合作聯絡模組的 client-safe 公開介面：只匯出純 domain 規則與常數。
 * 「use client」元件由此匯入，與伺服器共用同一份驗證規則。
 */
export * from "./domain/inquiry";
export * from "./domain/inquiry-fields";
