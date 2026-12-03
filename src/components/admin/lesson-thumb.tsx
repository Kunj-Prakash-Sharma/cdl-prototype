import { ImageOff, Play } from "lucide-react";
import { cn, formatClock } from "@/lib/format";

/**
 * A 16:9 picture of a lesson's video (docs/specs/admin-redesign.md, admin only). With a thumbnail it shows the picture;
 * a video without one shows the navy tile with a gold play icon; no video shows a plain grey tile. `number` is the
 * lesson number badge (top left) and `duration` the length chip (bottom right). Decoration only: it has no text for
 * assistive tech, the title next to it says what the lesson is.
 */
export function LessonThumb({
  url,
  hasVideo,
  number,
  durationSec,
  dim = false,
  fileRemoved = false,
  className,
}: {
  url: string | null;
  hasVideo: boolean;
  number?: number;
  durationSec?: number | null;
  dim?: boolean;
  /** A previous video whose file was erased: a "File removed" tile instead of a picture. */
  fileRemoved?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      data-testid="lesson-thumb"
      className={cn(
        "relative aspect-video shrink-0 overflow-hidden rounded-xl ring-1 ring-line",
        hasVideo ? "bg-brand-800" : "bg-mist",
        dim && "opacity-60",
        className,
      )}
    >
      {url && !fileRemoved ? (
        // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed storage link: not an optimizable static asset
        <img src={url} alt="" className="size-full object-cover" />
      ) : fileRemoved ? (
        <span className="absolute inset-0 grid place-items-center gap-1 text-xs font-semibold text-muted">
          <ImageOff className="size-5" />
        </span>
      ) : hasVideo ? (
        <span className="absolute inset-0 grid place-items-center text-sun-500">
          <Play className="size-1/4 min-w-4 fill-current" />
        </span>
      ) : null}
      {url && hasVideo && !fileRemoved && (
        <span className="absolute inset-0 grid place-items-center text-sun-400">
          <Play className="size-1/5 min-w-4 fill-current drop-shadow" />
        </span>
      )}
      {number !== undefined && (
        <span className="absolute top-1 left-1 grid min-w-5 place-items-center rounded-full bg-white/95 px-1.5 text-[11px] leading-5 font-bold text-brand-700">
          {number}
        </span>
      )}
      {durationSec ? (
        <span className="absolute right-1 bottom-1 rounded-md bg-ink/80 px-1.5 text-[11px] leading-5 font-semibold text-white">
          {formatClock(durationSec)}
        </span>
      ) : null}
    </div>
  );
}
