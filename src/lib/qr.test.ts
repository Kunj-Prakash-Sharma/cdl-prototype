import QRCode from "qrcode";
import { describe, expect, it } from "vitest";
import { qrPath } from "./qr";

describe("qrPath", () => {
  it("draws one square per dark module, inside a 4-module quiet zone", () => {
    const text = "https://example.com/learn?code=DPSIND-7K2Q9X";
    const { modules } = QRCode.create(text, { errorCorrectionLevel: "M" });
    let dark = 0;
    for (let i = 0; i < modules.data.length; i++) dark += modules.data[i] ? 1 : 0;
    const { size, d } = qrPath(text);
    expect(size).toBe(modules.size + 8);
    expect(d.match(/M/g)).toHaveLength(dark);
    expect(d.startsWith("M4 4h1v1h-1z")).toBe(true); // the top-left finder pattern starts at the quiet zone
    expect(d).toMatch(/^[Mhvz0-9 -]+$/); // path commands only
  });
});
