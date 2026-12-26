import { describe, expect, it } from "vitest";
import { uniqueConflictFields } from "@/lib/prisma-errors";
import { uniqueConflict } from "../helpers/unique-conflict";

describe("uniqueConflictFields", () => {
  it.each([
    ["單一欄位", uniqueConflict("Role", "key"), ["key"]],
    ["名稱以 key 結尾的其他欄位不算 key", uniqueConflict("Upload", "storageKey"), ["storageKey"]],
    ["複合欄位", uniqueConflict("RolePermission", "roleId_permissionKey"), ["roleId", "permissionKey"]],
    ["adapter 直接提供欄位", { driverAdapterError: { cause: { constraint: { fields: ["slug"] } } } }, ["slug"]],
    ["主鍵", { driverAdapterError: { cause: { constraint: { index: "Role_pkey" }, table: "Role" } } }, []],
    ["沒有資訊", undefined, []],
  ])("%s", (_name, meta, expected) => {
    expect(uniqueConflictFields(meta)).toEqual(expected);
  });
});
