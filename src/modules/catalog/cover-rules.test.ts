import { describe, expect, it } from "vitest";
import { COVER_MAX_BYTES, coverContentTypeOf, coverKey, isCoverKeyFor, validateCoverFile } from "./cover-rules";

describe("validateCoverFile", () => {
  it.each([
    ["cover.png", "image/png", "image/png"],
    ["Cover Photo.JPG", "image/jpeg", "image/jpeg"],
    ["a.jpeg", "", "image/jpeg"],
    ["a.webp", "application/octet-stream", "image/webp"],
  ])("accepts %s (declared %j) and signs %s", (fileName, declared, signed) => {
    const res = validateCoverFile({ fileName, contentType: declared, sizeBytes: 1000 });
    expect(res).toMatchObject({ ok: true, contentType: signed });
  });

  it("refuses types that are not images we allow, including SVG and a renamed script", () => {
    for (const fileName of ["cover.svg", "cover.gif", "cover.html", "cover.pdf", "cover", "cover.png.exe", ".png"]) {
      expect(validateCoverFile({ fileName, contentType: "", sizeBytes: 1000 })).toEqual({
        ok: false,
        code: "file_type_not_allowed",
      });
    }
  });

  it("refuses a declared type that does not match the extension", () => {
    expect(validateCoverFile({ fileName: "cover.png", contentType: "text/html", sizeBytes: 1000 })).toEqual({
      ok: false,
      code: "file_type_not_allowed",
    });
    expect(validateCoverFile({ fileName: "cover.png", contentType: "image/jpeg", sizeBytes: 1000 }).ok).toBe(false);
  });

  it("limits the size to 2 MB and refuses empty or fractional sizes", () => {
    expect(validateCoverFile({ fileName: "a.png", contentType: "", sizeBytes: COVER_MAX_BYTES }).ok).toBe(true);
    expect(validateCoverFile({ fileName: "a.png", contentType: "", sizeBytes: COVER_MAX_BYTES + 1 })).toEqual({
      ok: false,
      code: "file_too_large",
    });
    for (const sizeBytes of [0, -5, 1.5, Number.NaN]) {
      expect(validateCoverFile({ fileName: "a.png", contentType: "", sizeBytes })).toEqual({
        ok: false,
        code: "invalid_input",
      });
    }
  });

  it("returns a safe file name (no folders, no odd characters)", () => {
    const res = validateCoverFile({ fileName: "../../my cover (1)!.png", contentType: "", sizeBytes: 10 });
    expect(res.ok && res.fileName).toBe("my cover _1__.png");
  });
});

describe("cover keys", () => {
  it("builds a key inside the course's own folder, one folder per upload", () => {
    expect(coverKey("my-course", "u1", "a.png")).toBe("covers/my-course/u1/a.png");
    expect(coverKey("my-course", "u2", "a.png")).not.toBe(coverKey("my-course", "u1", "a.png"));
  });

  it("accepts only keys under this course's folder", () => {
    expect(isCoverKeyFor("my-course", "covers/my-course/u1/a.png")).toBe(true);
    expect(isCoverKeyFor("my-course", "covers/other-course/u1/a.png")).toBe(false);
    expect(isCoverKeyFor("my-course", "resources/x/y.pdf")).toBe(false);
    expect(isCoverKeyFor("my-course", "covers/my-course/../other/a.png")).toBe(false);
    expect(isCoverKeyFor("my", "covers/my-course/u1/a.png")).toBe(false); // a prefix of the name is not the folder
  });

  it("knows the content type from the extension", () => {
    expect(coverContentTypeOf("covers/c/u/a.PNG")).toBe("image/png");
    expect(coverContentTypeOf("covers/c/u/a.jpeg")).toBe("image/jpeg");
    expect(coverContentTypeOf("covers/c/u/a.svg")).toBeUndefined();
  });
});
