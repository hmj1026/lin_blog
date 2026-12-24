import { cva } from "class-variance-authority";

/** 按鈕外觀；連結與 server component 直接使用這個函式，可點擊的按鈕使用 `Button`。 */
export const buttonStyles = cva(
  "ui-button inline-flex items-center justify-center rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 gap-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-purple disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
  {
    variants: {
      variant: {
        primary: "bg-brand text-white border border-brand hover:bg-brand-hover",
        secondary: "bg-white text-primary border border-base-300 hover:bg-base-100",
        ghost: "bg-transparent text-primary border border-transparent hover:bg-base-200",
        danger: "bg-white text-danger border border-danger hover:bg-danger-soft",
        outline: "bg-white text-purple border border-purple hover:bg-purple/10",
        link: "text-purple underline underline-offset-4",
      },
      size: {
        sm: "px-3 py-2",
        md: "px-4 py-3",
        lg: "px-5 py-3.5",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);
