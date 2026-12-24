import type { Config } from "tailwindcss";

const color = (name: string) =>
  `color-mix(in srgb, var(--color-${name}) calc(<alpha-value> * 100%), transparent)`;

const config: Config = {
  // 後台固定淺色：深色樣式不套用到 .admin-layout 內；:where 不改變前台樣式的優先順序
  darkMode: ["variant", "&:is(.dark *):where(:not(.admin-layout *))"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: color("primary"),
        brand: { DEFAULT: color("brand-bg"), hover: "var(--color-brand-hover)" },
        // 不可命名為 card：會與 shadow-card 撞名，讓陰影變成顏色
        surface: color("card"),
        success: { DEFAULT: color("success"), soft: color("success-soft"), line: color("success-line") },
        warning: { DEFAULT: color("warning"), soft: color("warning-soft"), line: color("warning-line") },
        danger: { DEFAULT: color("danger"), soft: color("danger-soft"), line: color("danger-line") },
        info: { DEFAULT: color("info"), soft: color("info-soft"), line: color("info-line") },
        rail: {
          DEFAULT: color("rail"),
          active: color("rail-active"),
          line: color("rail-line"),
          text: color("rail-text"),
          muted: color("rail-muted"),
          mark: color("rail-mark"),
        },
        accent: {
          DEFAULT: "rgb(var(--color-accent-rgb) / <alpha-value>)",
          500: "rgb(var(--color-purple-rgb) / <alpha-value>)",
          600: "rgb(var(--color-purple-rgb) / <alpha-value>)",
        },
        "accent-hover": "var(--color-accent-hover)",
        purple: color("purple"),
        // 深色模式的醒目色，由版型決定
        amber: {
          400: "rgb(var(--color-amber-400-rgb) / <alpha-value>)",
          500: "rgb(var(--color-amber-500-rgb) / <alpha-value>)",
        },
        base: {
          50: color("neutral-50"),
          75: color("neutral-75"),
          100: color("neutral-100"),
          150: color("neutral-150"),
          200: color("neutral-200"),
          300: color("neutral-500"),
          500: color("neutral-500"),
          600: color("neutral-600"),
        },
        line: "var(--color-line)",
        control: color("control"),
      },
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Sen", "var(--font-sans)", "sans-serif"],
      },
      boxShadow: {
        soft: "0 18px 48px rgba(15, 23, 42, 0.12)",
        card: "0 12px 32px rgba(15, 23, 42, 0.08)",
      },
      backgroundImage: {
        "grid-light":
          "radial-gradient(circle at 1px 1px, rgba(0,0,0,0.08) 1px, transparent 0)",
      },
    },
  },
  plugins: [],
};
export default config;
