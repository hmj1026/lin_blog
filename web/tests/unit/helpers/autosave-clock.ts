import { afterEach, beforeEach, vi } from "vitest";
import { act, configure, getConfig } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

/**
 * 讓這個測試檔使用假時鐘：`findBy*` 與 `waitFor` 會直接推進時間，不必真的等自動儲存。
 *
 * Testing Library 只認得 Jest 的假時鐘，因此提供它會呼叫的 `jest.advanceTimersByTime`。
 * 只替換計時器與日期；每次推進後讓出一次事件迴圈，React 排定的更新與請求回應才會完成。
 */
export function useAutosaveClock() {
  const { unstable_advanceTimersWrapper } = getConfig();
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    Object.assign(globalThis, { jest: { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) } });
    configure({
      unstable_advanceTimersWrapper: async (advance) => {
        await act(async () => { await advance(); });
        await new Promise((resolve) => setImmediate(resolve));
      },
    });
  });
  afterEach(() => {
    configure({ unstable_advanceTimersWrapper });
    vi.useRealTimers();
    Reflect.deleteProperty(globalThis, "jest");
  });
}

/** 搭配假時鐘的 user-event；少了 `advanceTimers` 會停在每次輸入之間的等待。 */
export const setupUser = () => userEvent.setup({ advanceTimers: (ms) => { if (vi.isFakeTimers()) vi.advanceTimersByTime(ms); } });
