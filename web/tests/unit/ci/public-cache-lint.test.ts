// @vitest-environment node
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: process.cwd() });

/** 以專案設定檢查一段程式碼，回傳違反匯入限制的訊息。 */
async function restrictedImports(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages
    .filter((message) => message.ruleId === "no-restricted-imports")
    .map((message) => message.message);
}

describe("公開頁快取的 ESLint 規則（ADR-0008）", () => {
  it.each([
    ["公開頁讀取登入狀態", 'import { getSession } from "@/lib/auth";\nexport default getSession;\n', "src/app/(frontend)/sample/page.tsx"],
    ["公開頁讀取 cookies", 'import { cookies } from "next/headers";\nexport default cookies;\n', "src/app/(frontend)/sample/page.tsx"],
    ["共用元件讀取登入狀態", 'import { getSession } from "@/lib/auth";\nexport default getSession;\n', "src/components/sample.tsx"],
  ])("禁止%s", async (_name, code, filePath) => {
    expect((await restrictedImports(code, filePath)).join()).toContain("ADR-0008");
  });

  it("公開頁仍受原有的資料庫匯入限制", async () => {
    const messages = await restrictedImports(
      'import { prisma } from "@/lib/db";\nexport default prisma;\n',
      "src/app/(frontend)/sample/page.tsx",
    );
    expect(messages).toHaveLength(1);
  });

  it("後台 API 可以讀取登入狀態", async () => {
    const messages = await restrictedImports(
      'import { getSession } from "@/lib/auth";\nexport default getSession;\n',
      "src/app/api/sample/route.ts",
    );
    expect(messages).toEqual([]);
  });
});
