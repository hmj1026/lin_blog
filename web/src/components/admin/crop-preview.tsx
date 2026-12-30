import type { Rect, Size } from "@/lib/media/crop-geometry";

export type CropFrame = "square" | "circle" | "auto";

type PreviewProps = {
  url: string;
  frame: CropFrame;
  source: Rect;
  size: Size;
  natural: Size;
};

export function CropPreview({ url, frame, source, size, natural }: PreviewProps) {
  const aspect = size.width / size.height;
  const frameAspect = frame === "auto" ? aspect : 1;
  const width = Math.min(112, 112 * frameAspect);
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <div data-testid="crop-preview" style={{ width, aspectRatio: frameAspect }}
        className={`grid shrink-0 place-items-center overflow-hidden bg-base-100 ${frame === "circle" ? "rounded-full" : ""}`}>
        <div className="relative overflow-hidden" style={{ width: Math.min(width, 112 * aspect), aspectRatio: aspect }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- 預覽本機物件網址 */}
          <img alt="" src={url} className="absolute max-w-none" style={{
            left: `${-100 * source.x / source.width}%`,
            top: `${-100 * source.y / source.height}%`,
            width: `${100 * natural.width / source.width}%`,
            height: `${100 * natural.height / source.height}%`,
          }} />
        </div>
      </div>
      <div className="min-w-32 flex-1 space-y-1">
        <h2 className="font-semibold">前台預覽</h2>
        <p data-testid="crop-output-size">輸出尺寸 {size.width}×{size.height}</p>
        {frame !== "auto" && Math.abs(size.width - size.height) > size.height * 0.01 &&
          <p>前台會以底色補滿空白處</p>}
      </div>
    </div>
  );
}
