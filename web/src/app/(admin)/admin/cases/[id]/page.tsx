import { PostEditorPage } from "@/components/admin/post-editor-page";

export default async function AdminCaseEditPage({ params }: { params: Promise<{ id: string }> }) {
  return <PostEditorPage kind="CASE" id={(await params).id} />;
}
