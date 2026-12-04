import { describe, expect, it } from "vitest";
import { orderPageCount, orderSearchTerms, parseOrderFilters } from "./admin-orders";

describe("parseOrderFilters", () => {
  it("defaults to all statuses, no search, page 1", () => {
    expect(parseOrderFilters({})).toEqual({ status: "all", q: "", page: 1 });
  });

  it("keeps a known status and page, and trims the search", () => {
    expect(parseOrderFilters({ status: "refunded", q: "  pay_ABC  ", page: "3" })).toEqual({
      status: "refunded",
      q: "pay_ABC",
      page: 3,
    });
  });

  it("never trusts the URL: unknown status, bad or huge page, repeated params, long search", () => {
    expect(parseOrderFilters({ status: "deleted" }).status).toBe("all");
    expect(parseOrderFilters({ status: ["paid", "failed"] }).status).toBe("paid");
    expect(parseOrderFilters({ page: "-4" }).page).toBe(1);
    expect(parseOrderFilters({ page: "abc" }).page).toBe(1);
    expect(parseOrderFilters({ page: "99999999" }).page).toBe(10_000);
    expect(parseOrderFilters({ q: "x".repeat(500) }).q).toHaveLength(64);
  });
});

describe("orderSearchTerms", () => {
  it("is null for an empty search", () => {
    expect(orderSearchTerms("")).toBeNull();
  });

  it("matches gateway ids as typed and coupon codes uppercase", () => {
    expect(orderSearchTerms("save10")).toEqual({ ref: "save10", orderId: null, couponCode: "SAVE10" });
  });

  it("only searches our order id when the text is a uuid", () => {
    const id = "3F2504E0-4F89-11D3-9A0C-0305E82C3301";
    expect(orderSearchTerms(id)?.orderId).toBe(id.toLowerCase());
    expect(orderSearchTerms("3f2504e0-not-a-uuid")?.orderId).toBeNull();
  });
});

describe("orderPageCount", () => {
  it("is at least 1 and rounds up", () => {
    expect(orderPageCount(0)).toBe(1);
    expect(orderPageCount(20)).toBe(1);
    expect(orderPageCount(21)).toBe(2);
  });
});
