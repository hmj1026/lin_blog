/**
 * AdminPostForm 測試共用的模組替身。
 * `vi.mock` 會被提升到各測試檔頂端，因此各檔案以動態 import 取用這些 factory。
 */
import { vi } from "vitest";

export const navigationMock = {
  useRouter: () => ({
    push: vi.fn(),
    refresh: vi.fn(),
  }),
};

export const tiptapEditorMock = {
  TiptapEditor: ({ value, onChange, id, invalid, describedBy }: any) => (
    <textarea
      data-testid="tiptap-editor"
      id={id}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
};

export const coverUploaderMock = {
  CoverUploader: ({ onCoverChange, label = "Cover" }: any) => (
    <button onClick={() => onCoverChange("new-cover.jpg")}>Upload {label}</button>
  ),
};

export const previewModalMock = {
  PreviewModal: ({ onClose }: any) => (
    <div data-testid="preview-modal">
      Preview
      <button onClick={onClose}>Close</button>
    </div>
  ),
};
