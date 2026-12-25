"use client";

import { useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type MouseEvent } from "react";
import type { VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { buttonStyles } from "./button-styles";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonStyles>;

/**
 * 共用按鈕。`onClick` 回傳 Promise 時，在該 Promise 結束前忽略後續點擊，不會重複送出；
 * 等待期間以 `aria-disabled` 標示而非 `disabled`，避免鍵盤焦點遺失。
 * 同一份資料有多個操作時，呼叫端仍須以 `disabled` 停用其他按鈕。
 * 有焦點的按鈕被停用時瀏覽器會移走焦點；恢復可用後，若焦點沒有移到別處就交還。
 */
export function Button({ className, variant, size, onClick, disabled, ...props }: ButtonProps) {
  const [pending, setPending] = useState(false);
  const running = useRef(false);
  const element = useRef<HTMLButtonElement>(null);
  const lostFocus = useRef(false);

  useLayoutEffect(() => {
    if (disabled) {
      lostFocus.current = document.activeElement === element.current;
      return;
    }
    if (lostFocus.current && document.activeElement === document.body) element.current?.focus({ preventScroll: true });
    lostFocus.current = false;
  }, [disabled]);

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
      disabled={disabled}
      className={cn(buttonStyles({ variant, size }), className)}
      aria-disabled={pending || undefined}
      {...props}
      onClick={handleClick}
    />
  );
}
