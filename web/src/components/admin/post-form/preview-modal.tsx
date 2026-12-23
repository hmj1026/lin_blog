import { AdminDialog } from "@/components/admin/admin-dialog";
import { Button } from "@/components/ui/button";

type PreviewModalProps = {
  slug: string;
  onClose: () => void;
};

export function PreviewModal({ slug, onClose }: PreviewModalProps) {
  const previewUrl = `/api/preview?slug=${encodeURIComponent(slug.trim())}`;

  return (
    <AdminDialog
      open
      size="large"
      title={`預覽：${slug}`}
      onClose={onClose}
      actions={
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => window.open(previewUrl, "_blank", "noopener,noreferrer")}
          >
            新分頁
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            關閉
          </Button>
        </div>
      }
    >
      <iframe title="post-preview" src={previewUrl} className="h-[80dvh] w-full" />
    </AdminDialog>
  );
}
