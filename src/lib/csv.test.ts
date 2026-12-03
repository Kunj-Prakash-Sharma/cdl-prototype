import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";

describe("parseCsv", () => {
  it("reads plain rows with commas", () => {
    expect(parseCsv("Name,Mobile\nAsha,9876543210\n")).toEqual([
      ["Name", "Mobile"],
      ["Asha", "9876543210"],
    ]);
  });

  it("drops a byte order mark and reads CRLF and CR line ends", () => {
    expect(parseCsv("\uFEFFa,b\r\nc,d\re,f")).toEqual([
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
    ]);
  });

  it("reads quoted cells with commas, escaped quotes and line breaks", () => {
    expect(parseCsv('"Sharma, Asha","say ""hi""","line\none"\n')).toEqual([["Sharma, Asha", 'say "hi"', "line\none"]]);
  });

  it("sniffs a semicolon delimiter from the first line", () => {
    expect(parseCsv("Name;Mobile\nAsha;98765 43210")).toEqual([
      ["Name", "Mobile"],
      ["Asha", "98765 43210"],
    ]);
  });

  it("sniffs a tab delimiter", () => {
    expect(parseCsv("Name\tMobile\nAsha\t9876543210")).toEqual([
      ["Name", "Mobile"],
      ["Asha", "9876543210"],
    ]);
  });

  it("ignores delimiters inside quotes when sniffing", () => {
    expect(parseCsv('"a;b;c",d\ne,f')).toEqual([
      ["a;b;c", "d"],
      ["e", "f"],
    ]);
  });

  it("keeps empty cells and empty rows", () => {
    expect(parseCsv("a,,b\n\nc")).toEqual([["a", "", "b"], [""], ["c"]]);
  });

  it("reads back what toCsv writes", () => {
    const text = toCsv(["Code", "Note"], [["AB-12", 'a "b", c']]);
    expect(parseCsv(text)).toEqual([
      ["Code", "Note"],
      ["AB-12", 'a "b", c'],
    ]);
  });

  it("returns nothing for an empty file", () => {
    expect(parseCsv("")).toEqual([]);
  });
});
