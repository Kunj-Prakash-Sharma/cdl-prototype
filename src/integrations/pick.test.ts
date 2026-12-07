import { describe, expect, it, vi } from "vitest";
import { pickAdapter } from "./pick";

describe("pickAdapter", () => {
  const adapters = { fake: () => "fake-adapter", real: () => "real-adapter" };

  it("returns the chosen adapter", () => {
    expect(pickAdapter("sms", "real", adapters, "development")).toBe("real-adapter");
  });
  it("allows fake outside production", () => {
    expect(pickAdapter("sms", "fake", adapters, "development")).toBe("fake-adapter");
  });
  it("refuses fake in production", () => {
    expect(() => pickAdapter("sms", "fake", adapters, "production")).toThrow(/Refusing to use the fake sms/);
  });
  it("still refuses fake in production when the build flag is explicitly off", () => {
    expect(() => pickAdapter("sms", "fake", adapters, "production", false)).toThrow(/Refusing to use the fake sms/);
  });
  it("allows fake in production only when ALLOW_FAKE_ADAPTERS opts in (deployed dev, no vendor keys yet)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(pickAdapter("sms", "fake", adapters, "production", false, true)).toBe("fake-adapter");
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("ALLOW_FAKE_ADAPTERS"));
    } finally {
      warn.mockRestore();
    }
  });
  it("reads ALLOW_FAKE_ADAPTERS from env by default, and only the exact value `true`", () => {
    const before = process.env.ALLOW_FAKE_ADAPTERS;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      process.env.ALLOW_FAKE_ADAPTERS = "1";
      expect(() => pickAdapter("sms", "fake", adapters, "production", false)).toThrow(/Refusing to use the fake sms/);
      delete process.env.ALLOW_FAKE_ADAPTERS;
      expect(() => pickAdapter("sms", "fake", adapters, "production", false)).toThrow(/Refusing to use the fake sms/);
      process.env.ALLOW_FAKE_ADAPTERS = "true";
      expect(pickAdapter("sms", "fake", adapters, "production", false)).toBe("fake-adapter");
    } finally {
      warn.mockRestore();
      if (before === undefined) delete process.env.ALLOW_FAKE_ADAPTERS;
      else process.env.ALLOW_FAKE_ADAPTERS = before;
    }
  });
  it("lets `next build` import the fake adapter (it only prerenders, nothing is sent)", () => {
    expect(pickAdapter("sms", "fake", adapters, "production", true)).toBe("fake-adapter");
  });
  it("reads the build phase from NEXT_PHASE by default", () => {
    const before = process.env.NEXT_PHASE;
    try {
      process.env.NEXT_PHASE = "phase-production-build";
      expect(pickAdapter("sms", "fake", adapters, "production")).toBe("fake-adapter");
      process.env.NEXT_PHASE = "phase-production-server";
      expect(() => pickAdapter("sms", "fake", adapters, "production")).toThrow(/Refusing to use the fake sms/);
    } finally {
      if (before === undefined) delete process.env.NEXT_PHASE;
      else process.env.NEXT_PHASE = before;
    }
  });
  it("names the available adapters when the choice is unknown", () => {
    expect(() => pickAdapter("sms", "nope", adapters, "development")).toThrow(/Available: fake, real/);
  });
});
