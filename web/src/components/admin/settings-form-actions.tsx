import { Button } from "@/components/ui/button";
import type { useSettingsFields } from "./use-settings-fields";

type Form = Pick<ReturnType<typeof useSettingsFields>, "dirty" | "saving" | "message" | "save" | "requestCancel" | "unsaved">;

/** 外觀與首頁各設定表單共用的儲存、取消與狀態列。 */
export function SettingsFormActions({ form, saveLabel, cancelLabel }: { form: Form; saveLabel: string; cancelLabel: string }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={form.saving || !form.dirty} onClick={() => form.save()}>
          {form.saving ? "儲存中..." : saveLabel}
        </Button>
        {form.dirty ? <Button type="button" variant="ghost" disabled={form.saving} onClick={form.requestCancel}>{cancelLabel}</Button> : null}
        <p role="status" className="text-sm text-base-300">{form.dirty ? "有未儲存變更" : form.message}</p>
      </div>
      {form.unsaved.dialog}
    </>
  );
}
