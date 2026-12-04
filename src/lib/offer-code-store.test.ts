import { describe, expect, it } from "vitest";
import { codeFromSearch } from "./offer-code-store";

describe("codeFromSearch", () => {
  it("takes a code from the QR link, uppercased", () => {
    expect(codeFromSearch("?code=dpsind-7k2q9x")).toBe("DPSIND-7K2Q9X");
    expect(codeFromSearch("?x=1&code=DPSIND7K2Q9X")).toBe("DPSIND7K2Q9X");
  });
  it("ignores anything that does not look like a code", () => {
    expect(codeFromSearch("")).toBeNull();
    expect(codeFromSearch("?code=")).toBeNull();
    expect(codeFromSearch("?code=<script>")).toBeNull();
    expect(codeFromSearch(`?code=${"A".repeat(30)}`)).toBeNull();
  });
});
