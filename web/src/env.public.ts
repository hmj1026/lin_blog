import { invalidEnumMessage } from "@/lib/validations/validation-error";

const nodeEnvs = ["development", "production", "test"] as const;
const appEnvs = ["local", "staging", "production"] as const;

type PublicEnv = {
  NODE_ENV: typeof nodeEnvs[number];
  NEXT_PUBLIC_APP_ENV: typeof appEnvs[number];
  NEXT_PUBLIC_SITE_URL?: string;
  NEXT_PUBLIC_UPLOAD_BASE_URL?: string;
  NEXT_PUBLIC_GA_ID?: string;
  NEXT_PUBLIC_GTM_ID?: string;
  NEXT_PUBLIC_FB_PIXEL_ID?: string;
  NEXT_PUBLIC_RECAPTCHA_SITE_KEY?: string;
};

/** 瀏覽器只需驗證字串設定。逐一讀取環境變數，讓 Next.js 在建置時代入。 */
function readPublicEnv(): PublicEnv {
  const issues: { path: string[]; message: string }[] = [];

  /** 僅在未設定時採用第一個選項作為預設值。 */
  function choice<T extends string>(key: keyof PublicEnv, value: string | undefined, options: readonly T[]): T {
    if (value === undefined) return options[0];
    const match = options.find(option => option === value);
    if (match === undefined) issues.push({ path: [key], message: invalidEnumMessage(options, value) });
    return match ?? options[0];
  }

  /** 空網址代表相對路徑，合法網址保留原文。 */
  function optionalUrl(key: keyof PublicEnv, value: string | undefined) {
    if (!value) return undefined;
    if (!URL.canParse(value)) issues.push({ path: [key], message: "Invalid url" });
    return value;
  }

  const env = {
    NODE_ENV: choice("NODE_ENV", process.env.NODE_ENV, nodeEnvs),
    NEXT_PUBLIC_APP_ENV: choice("NEXT_PUBLIC_APP_ENV", process.env.NEXT_PUBLIC_APP_ENV, appEnvs),
    NEXT_PUBLIC_SITE_URL: optionalUrl("NEXT_PUBLIC_SITE_URL", process.env.NEXT_PUBLIC_SITE_URL),
    NEXT_PUBLIC_UPLOAD_BASE_URL: optionalUrl("NEXT_PUBLIC_UPLOAD_BASE_URL", process.env.NEXT_PUBLIC_UPLOAD_BASE_URL),
    NEXT_PUBLIC_GA_ID: process.env.NEXT_PUBLIC_GA_ID,
    NEXT_PUBLIC_GTM_ID: process.env.NEXT_PUBLIC_GTM_ID,
    NEXT_PUBLIC_FB_PIXEL_ID: process.env.NEXT_PUBLIC_FB_PIXEL_ID,
    NEXT_PUBLIC_RECAPTCHA_SITE_KEY: process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY,
  };
  if (issues.length) throw Object.assign(new Error(JSON.stringify(issues, null, 2)), { issues });
  return env;
}

export const publicEnv = readPublicEnv();
