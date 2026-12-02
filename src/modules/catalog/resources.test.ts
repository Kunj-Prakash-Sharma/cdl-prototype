import { describe, expect, it } from "vitest";
import { defaultResourceTitle, resourceKey, safeFileName, validateResourceFile } from "./resources";

const MB = 1024 * 1024;

describe("validateResourceFile", () => {
  it("accepts an allowed file and returns the safe name, the canonical type and a default title", () => {
    expect(
      validateResourceFile({ fileName: "Chapter_5 Checklist.pdf", contentType: "application/pdf", sizeBytes: 2 * MB }),
    ).toEqual({
      ok: true,
      fileName: "Chapter_5 Checklist.pdf",
      contentType: "application/pdf",
      title: "Chapter 5 Checklist",
    });
  });

  it("accepts every allowed extension", () => {
    for (const name of ["a.pdf", "a.docx", "a.xlsx", "a.pptx", "a.zip", "a.png", "a.jpg", "a.jpeg", "a.txt", "A.PDF"]) {
      expect(validateResourceFile({ fileName: name, contentType: "", sizeBytes: 10 })).toMatchObject({ ok: true });
    }
  });

  it("refuses files that can run in a browser or on a machine, and names with no extension", () => {
    for (const name of [
      "a.html",
      "a.htm",
      "a.svg",
      "a.js",
      "a.exe",
      "a.sh",
      "a.bat",
      "a.php",
      "a.jar",
      "README",
      ".pdf",
    ]) {
      expect(validateResourceFile({ fileName: name, contentType: "", sizeBytes: 10 })).toEqual({
        ok: false,
        code: "file_type_not_allowed",
      });
    }
  });

  it("refuses a declared type that does not belong to the extension, but accepts empty or generic types", () => {
    expect(validateResourceFile({ fileName: "a.pdf", contentType: "text/html", sizeBytes: 10 })).toEqual({
      ok: false,
      code: "file_type_not_allowed",
    });
    expect(validateResourceFile({ fileName: "a.png", contentType: "application/pdf", sizeBytes: 10 })).toMatchObject({
      ok: false,
    });
    expect(validateResourceFile({ fileName: "a.pdf", contentType: "", sizeBytes: 10 })).toMatchObject({ ok: true });
    expect(
      validateResourceFile({ fileName: "a.pdf", contentType: "application/octet-stream", sizeBytes: 10 }),
    ).toMatchObject({ ok: true });
    // The type that gets signed is always the right one for the extension.
    expect(
      validateResourceFile({ fileName: "a.zip", contentType: "application/x-zip-compressed", sizeBytes: 10 }),
    ).toMatchObject({
      ok: true,
      contentType: "application/zip",
    });
  });

  it("checks the size: 50 MB is the limit, empty and fractional sizes are invalid", () => {
    expect(validateResourceFile({ fileName: "a.pdf", contentType: "", sizeBytes: 50 * MB })).toMatchObject({
      ok: true,
    });
    expect(validateResourceFile({ fileName: "a.pdf", contentType: "", sizeBytes: 50 * MB + 1 })).toEqual({
      ok: false,
      code: "file_too_large",
    });
    for (const sizeBytes of [0, -5, 1.5, Number.NaN]) {
      expect(validateResourceFile({ fileName: "a.pdf", contentType: "", sizeBytes })).toEqual({
        ok: false,
        code: "invalid_input",
      });
    }
  });

  it("judges a file by its cleaned name, so a path trick cannot hide a bad extension", () => {
    expect(validateResourceFile({ fileName: "../../evil.html", contentType: "", sizeBytes: 10 })).toMatchObject({
      ok: false,
    });
    expect(
      validateResourceFile({ fileName: "report.html.pdf", contentType: "application/pdf", sizeBytes: 10 }),
    ).toMatchObject({
      ok: true,
      fileName: "report.html.pdf",
    });
  });
});

describe("safeFileName", () => {
  it("drops folders and path tricks", () => {
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("C:\\Users\\x\\notes.txt")).toBe("notes.txt");
    expect(safeFileName("/abs/path/file.pdf")).toBe("file.pdf");
  });

  it("keeps letters, digits, space and . _ -; replaces the rest and removes accents", () => {
    expect(safeFileName("Résumé (final).pdf")).toBe("Resume _final_.pdf");
    expect(safeFileName("a\u0000b\u001f.pdf")).toBe("a_b_.pdf");
    expect(safeFileName("Chapter 1 - Intro_v2.pdf")).toBe("Chapter 1 - Intro_v2.pdf");
    expect(safeFileName("<script>.txt")).toBe("script_.txt");
  });

  it("removes leading dots and collapses repeated dots and spaces", () => {
    expect(safeFileName(".hidden.pdf")).toBe("hidden.pdf");
    expect(safeFileName("a..b.pdf")).toBe("a.b.pdf");
    expect(safeFileName("a    b.pdf")).toBe("a b.pdf");
  });

  it("shortens a long name and keeps its extension", () => {
    const out = safeFileName(`${"x".repeat(300)}.pdf`);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out.endsWith(".pdf")).toBe(true);
  });

  it("never returns an empty name", () => {
    expect(safeFileName("")).toBe("file");
    expect(safeFileName("...")).toBe("file");
    expect(safeFileName("///")).toBe("file");
  });
});

describe("defaultResourceTitle and resourceKey", () => {
  it("makes a readable title from the file name", () => {
    expect(defaultResourceTitle("Chapter_5_Checklist.pdf")).toBe("Chapter 5 Checklist");
    expect(defaultResourceTitle("noext")).toBe("noext");
    expect(defaultResourceTitle("My Notes _v2_.pdf")).toBe("My Notes v2"); // no double spaces
    expect(defaultResourceTitle("x".repeat(200) + ".pdf").length).toBe(80);
  });

  it("puts resources under their own folder, by id", () => {
    expect(resourceKey("abc", "notes.pdf")).toBe("resources/abc/notes.pdf");
  });
});
