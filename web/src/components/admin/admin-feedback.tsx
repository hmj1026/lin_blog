import { Button } from "@/components/ui/button";

type AdminFeedbackProps = {
  tone: "success" | "error" | "info";
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  retryDisabled?: boolean;
};

/** 以一致且可被輔助科技讀取的方式呈現後台操作回饋。 */
export function AdminFeedback({ tone, message, onRetry, retryLabel = "重試", retryDisabled = false }: AdminFeedbackProps) {
  const isError = tone === "error";

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      className={`rounded-xl border p-4 text-sm ${
        isError
          ? "border-danger-line bg-danger-soft text-danger"
          : tone === "success"
            ? "border-success-line bg-success-soft text-success"
            : "border-line bg-base-50 text-primary"
      }`}
    >
      <p className="whitespace-pre-line">{message}</p>
      {onRetry ? (
        <Button type="button" size="sm" variant="secondary" className="mt-3" disabled={retryDisabled} onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  );
}
