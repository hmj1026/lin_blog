import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { logger } from "@/lib/logger";

describe("logger", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("logger methods", () => {
    it.each([
      ["debug", "log", "[DEBUG]", "Debug message"],
      ["info", "log", "[INFO]", "Info message"],
      ["warn", "warn", "[WARN]", "Warning message"],
      ["error", "error", "[ERROR]", "Error message"],
    ] as const)("輸出 %s 等級與訊息", (level, consoleMethod, tag, message) => {
      logger[level](message);
      expect(console[consoleMethod]).toHaveBeenCalledWith(expect.stringContaining(tag));
      expect(console[consoleMethod]).toHaveBeenCalledWith(expect.stringContaining(message));
    });

    it("輸出包含 context 的訊息", () => {
      logger.info("Message with context", { userId: "123" });
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining("Message with context"));
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('"userId":"123"'));
    });
  });

  describe("logger.child", () => {
    it("建立帶有預設 context 的 child logger", () => {
      const childLogger = logger.child({ service: "test-service" });
      childLogger.info("Child logger message");
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining("Child logger message"));
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining('"service":"test-service"'));
    });

    it("合併預設 context 與呼叫端額外 context", () => {
      const childLogger = logger.child({ service: "test-service" });
      childLogger.debug("Debug", { extra: "data" });
      childLogger.warn("Warn", { extra: "data" });
      childLogger.error("Error", { extra: "data" });
      const merged = JSON.stringify({ service: "test-service", extra: "data" });
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining("Debug"));
      expect(console.log).toHaveBeenCalledWith(expect.stringContaining(merged));
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("Warn"));
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(merged));
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining("Error"));
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining(merged));
    });
  });
});
