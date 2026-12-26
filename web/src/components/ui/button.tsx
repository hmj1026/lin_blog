"use client";

import { useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type MouseEvent } from "react";
import type { VariantProps } from "class-variance-authority";
import { useHydrated } from "@/hooks/use-hydrated";
import { cn } from "@/lib/utils";
import { buttonStyles } from "./button-styles";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonStyles>;

/**
 * 沒有外觀的按鈕。伺服器輸出的按鈕在 React 接手前看得到也點得到，但沒有人處理；
 * 這裡與 `Button` 一律停用到 hydration 完成，呼叫端不需自行判斷。
 */
export function PlainButton({ disabled, ...props }: ComponentProps<"button">) {
  const hydrated = useHydrated();
  return <button {...props} disabled={disabled || !hydrated} />;
}

/**
 * 共用按鈕；hydration 完成前停用，但外觀不變，避免每次載入都閃一下。`onClick` 回傳 Promise 時，在該 Promise 結束前忽略後續點擊，不會重複送出；
 * 等待期間以 `aria-disabled` 標示而非 `disabled`，避免鍵盤焦點遺失。
 * 同一份資料有多個操作時，呼叫端仍須以 `disabled` 停用其他按鈕。
 * 有焦點的按鈕被停用時瀏覽器會移走焦點；恢復可用後，若焦點沒有移到別處就交還。
 */
export function Button({ className, variant, size, onClick, disabled, ...props }: ButtonProps) {
  const hydrated = useHydrated();
  const unavailable = disabled || !hydrated;
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const element = useRef<HTMLButtonElement>(null);
  const lostFocus = useRef(false);

  useLayoutEffect(() => {
    if (unavailable) {
      lostFocus.current = document.activeElement === element.current;
      return;
    }
    if (lostFocus.current && document.activeElement === document.body) element.current?.focus({ preventScroll: true });
    lostFocus.current = false;
  }, [unavailable]);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (running.current) {
      event.preventDefault();
      return;
    }
    const result: unknown = onClick?.(event);
    if (!(result instanceof Promise)) return;
    running.current = true;
    setPending(true);
    void result.finally(() => {
      running.current = false;
      setPending(false);
    });
  };

  return (
    <button
      ref={element}
      disabled={unavailable}
      className={cn(buttonStyles({ variant, size }), !hydrated && !disabled && "disabled:!opacity-100", className)}
      aria-disabled={pending || undefined}
      {...props}
      onClick={handleClick}
    />
  );
}
