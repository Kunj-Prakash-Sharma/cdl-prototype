import { qrPath } from "@/lib/qr";

/** A QR code drawn on the server as plain SVG (D101). Scales to its box; dark on white for any printer. */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const { size, d } = qrPath(value);
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={size} height={size} className="fill-white" />
      <path d={d} className="fill-ink" />
    </svg>
  );
}
