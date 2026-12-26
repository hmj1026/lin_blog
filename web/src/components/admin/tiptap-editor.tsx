"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import ImageResize from "tiptap-extension-resize-image";
import TextAlign from "@tiptap/extension-text-align";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { ImageCropperModal, cropImageToBlob } from "@/components/admin/image-cropper-modal";
import { uploadImageBlob } from "@/lib/media/upload-image";
import { MediaPicker, type PickedImage } from "@/components/admin/media-picker";
import { PickedImagePanel } from "@/components/admin/picked-image-panel";
import { useCanUpload } from "@/components/admin/upload-permission";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Quote,
  Link as LinkIcon,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Minus,
  ImagePlus,
  Code,
} from "lucide-react";
import { requestErrorMessage } from "@/lib/api-client";

type Props = {
  value: string;
  onChange: (html: string) => void;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
};

// 工具欄按鈕包裝元件（含 Tooltip）
type ToolbarButtonProps = {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
};

function ToolbarButton({ icon, label, onClick, disabled, active }: ToolbarButtonProps) {
  return (
    <Button
      type="button"
      size="sm"
      variant={active ? "primary" : "secondary"}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="size-9 p-2!"
    >
      {icon}
    </Button>
  );
}

export function TiptapEditor({ value, onChange, id, invalid, describedBy }: Props) {
  const canUpload = useCanUpload();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [mode, setMode] = useState<"visual" | "html">("visual");
  const [htmlDraft, setHtmlDraft] = useState(value);
  // 圖片裁切狀態
  const [cropOpen, setCropOpen] = useState(false);
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  // 媒體庫選出、尚未插入的圖片
  const [picked, setPicked] = useState<PickedImage | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      // StarterKit v3 已內含 link 與 underline，只在這裡設定，避免重複註冊
      StarterKit.configure({
        heading: { levels: [2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
        },
      }),
      ImageResize.configure({
        allowBase64: true,
      }),
      TextAlign.configure({
        types: ["heading", "paragraph"],
      }),
    ],
    content: value,
    editorProps: {
      attributes: {
        "aria-label": "文章內容編輯器",
        class:
          "min-h-[360px] rounded-2xl border border-control bg-surface p-6 shadow-card focus:outline-hidden wysiwyg",
      },
    },
    onUpdate({ editor }) {
      onChange(editor.getHTML());
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (editor.getHTML() === value) return;
    editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);

  // editorProps 只在建立時決定屬性，驗證狀態要直接寫到 contenteditable 元素上。
  useEffect(() => {
    const element = editor?.view?.dom;
    if (!element) return;
    const attributes = { id, "aria-invalid": invalid ? "true" : undefined, "aria-describedby": describedBy };
    for (const [name, attribute] of Object.entries(attributes)) {
      if (attribute) element.setAttribute(name, attribute);
      else element.removeAttribute(name);
    }
  }, [editor, id, invalid, describedBy]);

  // mode／value 變更時同步 HTML 草稿：以 render 期 reset（React 官方
  // adjusting-state-when-props-change 模式）取代 effect 內 setState；
  // htmlDraft 初始值已是 value，等同原 effect 的 mount 行為
  const [prevDraftKey, setPrevDraftKey] = useState({ mode, value });
  if (mode !== prevDraftKey.mode || value !== prevDraftKey.value) {
    setPrevDraftKey({ mode, value });
    if (mode === "html") {
      setHtmlDraft(value);
    }
  }

  async function uploadBlobAndInsert(blob: Blob, fileName: string) {
    if (!editor) return;
    setUploading(true);
    try {
      const result = await uploadImageBlob(blob, fileName);
      editor.chain().focus().setImage({ src: result.src, alt: fileName }).run();
    } finally {
      setUploading(false);
    }
  }

  function handleFileSelect(file: File) {
    setUploadError(null);
    // 清理之前的 URL
    if (selectedImageUrl) URL.revokeObjectURL(selectedImageUrl);
    const url = URL.createObjectURL(file);
    setSelectedImageUrl(url);
    setSelectedFileName(file.name);
    setCropOpen(true);
  }

  function cleanupSelectedImage() {
    if (selectedImageUrl) URL.revokeObjectURL(selectedImageUrl);
    setSelectedImageUrl(null);
    setSelectedFileName("");
  }

  function toggleLink() {
    if (!editor) return;
    const previousUrl = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("連結 URL", previousUrl || "");
    if (url === null) return;
    if (url.trim() === "") {
      editor.chain().focus().unsetLink().run();
      return;
    }
    editor.chain().focus().setLink({ href: url.trim() }).run();
  }

  if (!editor) return null;

  return (
    <div className="space-y-3 rounded-2xl focus-within:outline focus-within:outline-2 focus-within:outline-offset-4">
      <div className="flex flex-wrap items-center gap-1">
        {/* 視覺內容原始碼：僅檢視/編輯目前視覺內容的 HTML 原始碼，仍會在儲存時嚴格 sanitize；
            並非文章層級的「原始 HTML 模式」（後者在文章表單的模式選擇器中設定）。 */}
        <Button
          type="button"
          size="sm"
          variant={mode === "html" ? "primary" : "secondary"}
          onClick={() => {
            if (mode === "html") {
              setMode("visual");
              editor.commands.setContent(htmlDraft || "<p></p>", { emitUpdate: false });
              onChange(editor.getHTML());
            } else {
              setHtmlDraft(editor.getHTML());
              setMode("html");
            }
          }}
          aria-label="視覺內容原始碼"
          title="視覺內容原始碼（仍會嚴格 sanitize，非文章層級原始 HTML 模式）"
          className="size-9 p-2!"
        >
          <Code className="h-4 w-4" />
        </Button>

        <div className="w-px h-6 bg-line mx-1" />

        {/* 文字格式 */}
        <ToolbarButton
          icon={<Bold className="h-4 w-4" />}
          label="粗體"
          onClick={() => editor.chain().focus().toggleBold().run()}
        />
        <ToolbarButton
          icon={<Italic className="h-4 w-4" />}
          label="斜體"
          onClick={() => editor.chain().focus().toggleItalic().run()}
        />
        <ToolbarButton
          icon={<UnderlineIcon className="h-4 w-4" />}
          label="底線"
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        />
        <ToolbarButton
          icon={<Strikethrough className="h-4 w-4" />}
          label="刪除線"
          onClick={() => editor.chain().focus().toggleStrike().run()}
        />

        <div className="w-px h-6 bg-line mx-1" />

        {/* 標題 */}
        <ToolbarButton
          icon={<Heading2 className="h-4 w-4" />}
          label="H2"
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        />
        <ToolbarButton
          icon={<Heading3 className="h-4 w-4" />}
          label="H3"
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        />

        <div className="w-px h-6 bg-line mx-1" />

        {/* 列表 */}
        <ToolbarButton
          icon={<List className="h-4 w-4" />}
          label="無序清單"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        />
        <ToolbarButton
          icon={<ListOrdered className="h-4 w-4" />}
          label="有序清單"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        />
        <ToolbarButton
          icon={<Quote className="h-4 w-4" />}
          label="引言"
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
        />

        <div className="w-px h-6 bg-line mx-1" />

        {/* 連結 */}
        <ToolbarButton
          icon={<LinkIcon className="h-4 w-4" />}
          label="連結"
          onClick={toggleLink}
        />

        <div className="w-px h-6 bg-line mx-1" />

        {/* 對齊 */}
        <ToolbarButton
          icon={<AlignLeft className="h-4 w-4" />}
          label="靠左"
          onClick={() => editor.chain().focus().setTextAlign("left").run()}
        />
        <ToolbarButton
          icon={<AlignCenter className="h-4 w-4" />}
          label="置中"
          onClick={() => editor.chain().focus().setTextAlign("center").run()}
        />
        <ToolbarButton
          icon={<AlignRight className="h-4 w-4" />}
          label="靠右"
          onClick={() => editor.chain().focus().setTextAlign("right").run()}
        />

        <div className="w-px h-6 bg-line mx-1" />

        {/* 分隔線 */}
        <ToolbarButton
          icon={<Minus className="h-4 w-4" />}
          label="分隔線"
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
        />

        {/* 圖片 */}
        {canUpload && (
          <>
            <ToolbarButton
              icon={<ImagePlus className="h-4 w-4" />}
              label={uploading ? "上傳中..." : "插入圖片"}
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || mode === "html"}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                handleFileSelect(file);
                e.target.value = "";
              }}
            />
          </>
        )}
        <MediaPicker label="內文圖片" disabled={mode === "html"} onSelect={setPicked} />
      </div>

      {picked && (
        <PickedImagePanel key={picked.src} image={picked} disabled={mode === "html"} onCancel={() => setPicked(null)}
          onInsert={({ src, alt }) => {
            editor.chain().focus().setImage({ src, alt }).run();
            setPicked(null);
          }} />
      )}

      {/* 圖片裁切模態框 */}
      <ImageCropperModal
        open={cropOpen}
        imageUrl={selectedImageUrl}
        initialAspect={16 / 9}
        onCancel={() => {
          setCropOpen(false);
          setUploadError(null);
          cleanupSelectedImage();
        }}
        onConfirm={async ({ cropAreaPixels, outputWidth, outputHeight, mimeType }) => {
          if (!selectedImageUrl) return;
          setUploadError(null);
          setUploading(true);
          try {
            const blob = await cropImageToBlob({
              imageSrc: selectedImageUrl,
              cropAreaPixels,
              outputWidth,
              outputHeight,
              mimeType,
            });
            await uploadBlobAndInsert(blob, selectedFileName);
            setCropOpen(false);
            cleanupSelectedImage();
          } catch (error) {
            setCropOpen(false);
            setUploadError(requestErrorMessage(error, "圖片裁切上傳失敗"));
          } finally {
            setUploading(false);
          }
        }}
      />
      {uploadError ? (
        <AdminFeedback
          tone="error"
          message={uploadError}
          retryLabel="重新開啟裁切"
          onRetry={() => {
            setUploadError(null);
            if (selectedImageUrl) setCropOpen(true);
          }}
        />
      ) : null}
      {mode === "html" ? (
        <div className="space-y-2">
          <textarea
            aria-label="文章內容 HTML 原始碼"
            id={id}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            className="min-h-[360px] w-full rounded-2xl border border-control bg-surface p-6 text-sm text-primary shadow-card focus:outline-hidden font-mono"
            value={htmlDraft}
            onChange={(e) => {
              setHtmlDraft(e.target.value);
              // 立即回報，讓未切回視覺模式的修改也能儲存並觸發未儲存提醒
              onChange(e.target.value);
            }}
          />
          <p className="text-xs text-base-300">
            進階「視覺內容原始碼」檢視：僅供編輯目前視覺內容的 HTML，儲存時仍會嚴格 sanitize；
            這不是文章層級的「原始 HTML 模式」。
          </p>
        </div>
      ) : (
        <EditorContent editor={editor} />
      )}
    </div>
  );
}
