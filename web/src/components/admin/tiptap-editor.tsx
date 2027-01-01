"use client";

import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import ImageResize from "tiptap-extension-resize-image";
import TextAlign from "@tiptap/extension-text-align";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { AdminFeedback } from "@/components/admin/admin-feedback";
import { cropSettings } from "@/lib/media/image-purposes";
import { ImageCropperModal } from "@/components/admin/image-cropper-modal";
import { needsCrop, uploadCroppedImage, uploadImageBlob } from "@/lib/media/upload-image";
import { MediaPicker, type PickedImage } from "@/components/admin/media-picker";
import { PickedImagePanel } from "@/components/admin/picked-image-panel";
import { ImageSettingsPanel, type ImageSettings } from "@/components/admin/image-settings-panel";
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
import { VISUAL_ALIGNMENTS } from "@/lib/utils/visual-content-rules";

type Props = {
  value: string;
  onChange: (html: string) => void;
  id?: string;
  invalid?: boolean;
  describedBy?: string;
  /** 鎖住內文；工具列按鈕由外層的 fieldset 停用。 */
  disabled?: boolean;
};

/** 套件的圖片節點只保留既有屬性；加上手機版屬性，重新開啟與複製貼上才不會遺失。 */
const ContentImageNode = ImageResize.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      "data-mobile-src": { default: null },
      "data-mobile-width": { default: null },
      "data-mobile-height": { default: null },
    };
  },
});

type SelectedImage = { pos: number; src: string; caption: string; mobileSrc: string };

function readSelectedImage(editor: Editor): SelectedImage | null {
  const { selection } = editor.state;
  // 只有整個節點的選取帶 node
  const node = "node" in selection ? (selection.node as { attrs: Record<string, string | null> }) : null;
  if (!node?.attrs.src) return null;
  const { src, title, "data-mobile-src": mobileSrc } = node.attrs;
  return { pos: selection.from, src, caption: title ?? "", mobileSrc: mobileSrc ?? "" };
}

/** 插入圖片並把游標放到圖片後方可輸入的段落：套件插入後整張圖仍被選取，直接打字會蓋掉它。 */
function insertImage(editor: Editor, image: { src: string; alt: string }) {
  let atEnd = false;
  editor.chain()
    .command(({ tr, commands }) => {
      // 已選取的圖片不被新圖取代：先在它後面開一個段落
      if ("node" in tr.selection) {
        const end = tr.selection.to;
        commands.insertContentAt(end, { type: "paragraph" });
        commands.setTextSelection(end + 1);
      }
      const { $to } = tr.selection;
      atEnd = $to.parentOffset === $to.parent.content.size;
      return true;
    })
    .setImage(image)
    .command(({ tr, commands }) => {
      if (!("node" in tr.selection)) return true;
      const end = tr.selection.to;
      const next = tr.doc.resolve(end).nodeAfter;
      // 後面已有空段落就用它；原本在段落結尾時另開一段，打的字才不會併進下一段
      const blank = next?.type.name === "paragraph" && !next.content.size;
      if (!blank && (atEnd || !next?.isTextblock)) commands.insertContentAt(end, { type: "paragraph" });
      return commands.setTextSelection(end + 1);
    })
    .scrollIntoView()
    .run();
  // 指令的 focus() 要到下一個畫面才生效，期間焦點已在編輯區而 DOM 游標不在，按鍵會整個遺失；
  // 這裡同步聚焦，游標一併寫回 DOM
  editor.view.focus();
}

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

export function TiptapEditor({ value, onChange, id, invalid, describedBy, disabled = false }: Props) {
  const canUpload = useCanUpload();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [mode, setMode] = useState<"visual" | "html">("visual");
  const [htmlDraft, setHtmlDraft] = useState(value);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // 媒體庫選出、尚未插入的圖片
  const [picked, setPicked] = useState<PickedImage | null>(null);
  const [selected, setSelected] = useState<SelectedImage | null>(null);
  // 載入內文時編輯器會自行選取節點；編輯者碰過編輯區才顯示圖片設定
  const [touched, setTouched] = useState(false);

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
      ContentImageNode.configure({
        allowBase64: true,
        // 圖片對齊不會儲存，控制項由 globals.css 隱藏；關閉行內樣式才蓋得過
        unstyledControls: true,
      }),
      TextAlign.configure({
        types: ["heading", "paragraph"],
        // 不提供儲存時會移除的左右對齊（快捷鍵 Mod+Shift+J）
        alignments: VISUAL_ALIGNMENTS,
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
    // 載入內文後圖片可能已是選取中的節點，再點一次不會有新的交易
    onFocus({ editor }) {
      setTouched(true);
      setSelected(readSelectedImage(editor));
    },
    onTransaction({ editor }) {
      setSelected(readSelectedImage(editor));
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (editor.getHTML() === value) return;
    editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    // 不觸發 onUpdate：切換鎖定不是編輯
    if (editor && editor.isEditable === disabled) editor.setEditable(!disabled, false);
  }, [editor, disabled]);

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

  async function uploadAndInsert(send: () => Promise<{ src: string }>, fileName: string) {
    if (!editor) return;
    setUploadError(null);
    setUploading(true);
    try {
      const result = await send();
      // 裁切視窗開著時編輯區不能聚焦，關閉時又會把焦點還給開啟前的元素：先關好再插入
      flushSync(() => setCropFile(null));
      insertImage(editor, { src: result.src, alt: fileName });
    } catch (error) {
      setUploadError(requestErrorMessage(error, "圖片上傳失敗"));
    } finally {
      setUploading(false);
    }
  }

  function handleFileSelect(file: File) {
    setUploadError(null);
    if (needsCrop(file)) setCropFile(file);
    else void uploadAndInsert(() => uploadImageBlob(file, file.name), file.name);
  }

  function updateImage(target: { pos: number; src: string }, settings: ImageSettings) {
    if (!editor) return;
    const current = readSelectedImage(editor);
    if (current?.pos !== target.pos || current.src !== target.src) return;
    // 不移動焦點，圖說才能連續輸入
    editor.chain().setNodeSelection(current.pos).command(({ tr }) => {
      for (const [name, value] of Object.entries(settings)) tr.setNodeAttribute(current.pos, name, value);
      return true;
    }).setNodeSelection(current.pos).run();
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
          title="視覺內容原始碼（儲存時會移除不支援的格式；要保留請改用「原始 HTML」）"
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
        <MediaPicker purpose="content" disabled={mode === "html"} onSelect={setPicked} />
      </div>

      {picked && (
        <PickedImagePanel key={picked.src} image={picked} disabled={mode === "html"} onCancel={() => setPicked(null)}
          onInsert={({ src, alt }) => {
            insertImage(editor, { src, alt });
            setPicked(null);
          }} />
      )}

      {/* 圖片裁切模態框 */}
      <ImageCropperModal
        file={cropFile}
        {...cropSettings("content")}
        error={uploadError}
        onCancel={() => {
          setCropFile(null);
          setUploadError(null);
        }}
        onConfirm={(image) => cropFile ? uploadAndInsert(() => uploadCroppedImage(image, { file: cropFile }), cropFile.name) : undefined}
      />
      {uploadError && !cropFile ? <AdminFeedback tone="error" message={uploadError} /> : null}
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
            這裡編輯的是視覺內容的原始碼，儲存時會移除不支援的格式；要保留格式，請切換為「原始 HTML」。
          </p>
        </div>
      ) : (
        <EditorContent editor={editor} />
      )}
      {touched && selected && mode === "visual" && (
        <ImageSettingsPanel key={`${selected.pos}:${selected.src}`} pos={selected.pos} src={selected.src} caption={selected.caption}
          mobileSrc={selected.mobileSrc} onChange={updateImage} imageElement={() => editor.view.nodeDOM(selected.pos)} />
      )}
    </div>
  );
}
