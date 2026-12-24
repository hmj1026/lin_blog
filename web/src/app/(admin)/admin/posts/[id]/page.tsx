import { PostEditorPage } from "@/components/admin/post-editor-page";

export default async function AdminPostEditPage({ params }: { params: Promise<{ id: string }> }) {
  return <PostEditorPage kind="ARTICLE" id={(await params).id} />;
}
