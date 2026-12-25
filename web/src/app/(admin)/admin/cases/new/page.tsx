import { PostEditorPage } from "@/components/admin/post-editor-page";

export const dynamic = "force-dynamic";

export default function AdminCaseNewPage() {
  return <PostEditorPage kind="CASE" />;
}
