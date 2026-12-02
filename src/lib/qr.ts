// QR codes for the institution slips (D101). Server only. The `qrcode` package computes the module matrix; we draw it
// ourselves as one SVG path, so no generated markup is ever injected as raw HTML.
import QRCode from "qrcode";

/** Light cells around the code that scanners need (the QR standard asks for 4). */
const QUIET_ZONE = 4;

/** The code as an SVG path of 1×1 squares, plus the side of its square viewBox (quiet zone included). */
export function qrPath(text: string): { size: number; d: string } {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
  const parts: string[] = [];
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (modules.get(row, col)) parts.push(`M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`);
    }
  }
  return { size: modules.size + QUIET_ZONE * 2, d: parts.join("") };
}
