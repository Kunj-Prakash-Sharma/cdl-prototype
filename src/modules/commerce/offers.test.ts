import { describe, expect, it } from "vitest";
import {
  checkOfferCode,
  CODE_ALPHABET,
  codeState,
  dateRangeText,
  discountLabel,
  formatOfferCode,
  istDayEnd,
  istDayStart,
  lastIstDate,
  normalizeOfferCode,
  offerPrice,
  offerState,
  offerSummary,
  prefixFromName,
  productsText,
  validateNewOffer,
  type NewOfferInput,
  type OfferRule,
} from "./offers";

const START = istDayStart("2026-12-01"); // 2026-11-30T18:30:00Z
const END = istDayEnd("2026-12-15"); // 2026-12-15T18:30:00Z (midnight after 15 Dec, India time)
const offer = (over: Partial<OfferRule> = {}): OfferRule => ({
  paused: false,
  startsAt: START,
  endsAt: END,
  productRefs: null,
  ...over,
});
const fresh = { usedAt: null, cancelledAt: null, phoneKey: null };
const locked = { ...fresh, phoneKey: "a".repeat(64) };
const course = { kind: "course", slug: "python-for-beginners" } as const;
const bundle = { kind: "bundle", slug: "data-career-starter" } as const;
const DURING = new Date("2026-12-05T10:00:00Z");

const check = (over: Partial<Parameters<typeof checkOfferCode>[0]> = {}) =>
  checkOfferCode({
    offer: offer(),
    code: fresh,
    product: course,
    now: DURING,
    heldByOther: false,
    studentUsedOffer: false,
    lockedToOther: false,
    ...over,
  });

describe("normalizeOfferCode", () => {
  it("accepts any case, with or without the dash or spaces", () => {
    expect(normalizeOfferCode("DPSIND-7K2Q9X")).toBe("DPSIND7K2Q9X");
    expect(normalizeOfferCode("dpsind-7k2q9x")).toBe("DPSIND7K2Q9X");
    expect(normalizeOfferCode("  dpsind 7k2q 9x ")).toBe("DPSIND7K2Q9X");
    expect(normalizeOfferCode("DPSIND7K2Q9X")).toBe("DPSIND7K2Q9X");
  });

  it("refuses what cannot be a code", () => {
    expect(normalizeOfferCode("")).toBeNull();
    expect(normalizeOfferCode("AB-")).toBeNull();
    expect(normalizeOfferCode("DPS'IND")).toBeNull();
    expect(normalizeOfferCode("A".repeat(21))).toBeNull();
  });
});

describe("formatOfferCode", () => {
  it("puts the dash after the prefix", () => {
    expect(formatOfferCode("DPSIND", "DPSIND7K2Q9X")).toBe("DPSIND-7K2Q9X");
  });
  it("leaves a code that does not start with the prefix alone", () => {
    expect(formatOfferCode("ABC", "XYZ123")).toBe("XYZ123");
  });
});

describe("prefixFromName", () => {
  it("takes the first three letters of each word, up to six", () => {
    expect(prefixFromName("DPS Indore")).toBe("DPSIND");
    expect(prefixFromName("St. Xavier's College, Mumbai")).toBe("STXAVC");
    expect(prefixFromName("Indian Institute of Technology Delhi")).toBe("INDINS");
    expect(prefixFromName("Amity")).toBe("AMI");
  });
  it("falls back when no letters are left", () => {
    expect(prefixFromName("दिल्ली पब्लिक स्कूल")).toBe("OFFER");
    expect(prefixFromName("  ")).toBe("OFFER");
  });
  it("uses no look-alike characters in the random alphabet", () => {
    for (const c of "01OIL") expect(CODE_ALPHABET).not.toContain(c);
    expect(new Set(CODE_ALPHABET).size).toBe(CODE_ALPHABET.length);
  });
});

describe("India-time days", () => {
  it("starts at 00:00 India time and ends at the midnight after the last day", () => {
    expect(START.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(END.toISOString()).toBe("2026-12-15T18:30:00.000Z");
    expect(lastIstDate(END)).toBe("2026-12-15");
  });
  it("reads the range in words", () => {
    expect(dateRangeText(START, END)).toBe("from 1 Dec to 15 Dec 2026");
    expect(dateRangeText(START, istDayEnd("2026-12-01"))).toBe("on 1 Dec 2026");
    expect(dateRangeText(istDayStart("2026-12-20"), istDayEnd("2027-01-05"))).toBe("from 20 Dec 2026 to 5 Jan 2027");
  });
});

describe("offerPrice", () => {
  it("takes a percent off, floored to whole paise", () => {
    expect(offerPrice(399_900, { kind: "percent", value: 40 })).toEqual({
      pricePaise: 399_900,
      discountPaise: 159_960,
      amountPaise: 239_940,
    });
    expect(offerPrice(99_999, { kind: "percent", value: 33 }).discountPaise).toBe(32_999);
  });
  it("makes Free a ₹0 total", () => {
    expect(offerPrice(399_900, { kind: "free", value: 0 })).toEqual({
      pricePaise: 399_900,
      discountPaise: 399_900,
      amountPaise: 0,
    });
  });
  it("makes a ₹ amount that covers the price a ₹0 total", () => {
    expect(offerPrice(399_900, { kind: "fixed", value: 500_000 }).amountPaise).toBe(0);
    expect(offerPrice(399_900, { kind: "fixed", value: 399_900 }).amountPaise).toBe(0);
  });
  it("keeps the ₹1 minimum for a partial discount", () => {
    expect(offerPrice(399_900, { kind: "fixed", value: 399_850 })).toEqual({
      pricePaise: 399_900,
      discountPaise: 399_800,
      amountPaise: 100,
    });
    expect(offerPrice(10_000, { kind: "percent", value: 99 }).amountPaise).toBe(100);
  });
  it("labels the discount", () => {
    expect(discountLabel({ kind: "percent", value: 40 })).toBe("40% off");
    expect(discountLabel({ kind: "fixed", value: 50_000 })).toBe("₹500 off");
    expect(discountLabel({ kind: "free", value: 0 })).toBe("Free");
  });
});

describe("checkOfferCode", () => {
  it("accepts a fresh code inside the dates on any product", () => {
    expect(check()).toEqual({ ok: true });
    expect(check({ product: bundle })).toEqual({ ok: true });
  });

  it("works from the exact start, and not one millisecond before", () => {
    expect(check({ now: START })).toEqual({ ok: true });
    expect(check({ now: new Date(START.getTime() - 1) })).toEqual({ ok: false, code: "code_not_active_yet" });
  });

  it("works until one millisecond before the end, and not at the exact end", () => {
    expect(check({ now: new Date(END.getTime() - 1) })).toEqual({ ok: true });
    expect(check({ now: END })).toEqual({ ok: false, code: "coupon_expired" });
  });

  it("refuses a used or cancelled code", () => {
    expect(check({ code: { ...fresh, usedAt: DURING } })).toEqual({ ok: false, code: "code_used" });
    expect(check({ code: { ...fresh, cancelledAt: DURING } })).toEqual({ ok: false, code: "code_used" });
  });

  it("refuses every code of a paused offer", () => {
    expect(check({ offer: offer({ paused: true }) })).toEqual({ ok: false, code: "offer_paused" });
  });

  it("refuses the wrong course, and accepts each selected course or bundle", () => {
    const productRefs = ["course:python-for-beginners", "bundle:data-career-starter"];
    expect(check({ offer: offer({ productRefs }) })).toEqual({ ok: true });
    expect(check({ offer: offer({ productRefs }), product: bundle })).toEqual({ ok: true });
    expect(check({ offer: offer({ productRefs }), product: { kind: "course", slug: "other" } })).toEqual({
      ok: false,
      code: "coupon_not_for_this",
    });
    // A bundle with the same slug as a selected course is still another product.
    expect(check({ offer: offer({ productRefs: ["course:data-career-starter"] }), product: bundle })).toEqual({
      ok: false,
      code: "coupon_not_for_this",
    });
  });

  it("refuses a second code from the same offer for one student", () => {
    expect(check({ studentUsedOffer: true })).toEqual({ ok: false, code: "offer_already_used" });
  });

  it("refuses a code another student is paying with", () => {
    expect(check({ heldByOther: true })).toEqual({ ok: false, code: "code_in_use" });
  });

  it("says 'already used' before anything else", () => {
    expect(
      check({
        code: { ...locked, usedAt: DURING },
        offer: offer({ paused: true }),
        now: END,
        heldByOther: true,
        lockedToOther: true,
      }),
    ).toEqual({ ok: false, code: "code_used" });
  });

  it("refuses a code locked to another number, right after used and before everything else (D107)", () => {
    expect(check({ code: locked, lockedToOther: true })).toEqual({ ok: false, code: "code_not_yours" });
    expect(
      check({
        code: locked,
        lockedToOther: true,
        offer: offer({ paused: true }),
        now: END,
        heldByOther: true,
        studentUsedOffer: true,
      }),
    ).toEqual({ ok: false, code: "code_not_yours" });
    expect(check({ code: { ...locked, cancelledAt: DURING }, lockedToOther: true })).toEqual({
      ok: false,
      code: "code_used",
    });
  });

  it("lets the owner use a locked code, and ignores the flag on a plain code", () => {
    expect(check({ code: locked, lockedToOther: false })).toEqual({ ok: true });
    expect(check({ code: fresh, lockedToOther: true })).toEqual({ ok: true });
  });
});

describe("states", () => {
  const counts = { total: 10, used: 2, cancelled: 1 };
  it("reads an offer's state", () => {
    expect(offerState(offer(), counts, DURING)).toBe("active");
    expect(offerState(offer({ paused: true }), counts, DURING)).toBe("paused");
    expect(offerState(offer(), counts, new Date(START.getTime() - 1))).toBe("scheduled");
    expect(offerState(offer(), counts, END)).toBe("expired");
    expect(offerState(offer(), { total: 3, used: 2, cancelled: 1 }, DURING)).toBe("all_used");
  });
  it("reads a code's state", () => {
    expect(codeState(fresh, false)).toBe("unused");
    expect(codeState(fresh, true)).toBe("reserved");
    expect(codeState({ usedAt: DURING, cancelledAt: null }, true)).toBe("used");
    expect(codeState({ usedAt: null, cancelledAt: DURING }, false)).toBe("cancelled");
  });
});

describe("validateNewOffer", () => {
  const NOW = new Date("2026-12-02T06:00:00Z");
  const input = (over: Partial<NewOfferInput> = {}): NewOfferInput => ({
    institutionName: "  DPS   Indore ",
    discount: { kind: "percent", value: 40 },
    products: null,
    startsAt: START,
    endsAt: END,
    count: 200,
    codePrefix: "dpsind",
    ...over,
  });
  const exists = (p: { slug: string }) => p.slug !== "nope";
  const reason = (over: Partial<NewOfferInput>) => {
    const res = validateNewOffer(input(over), NOW, exists);
    return res.ok ? "ok" : res.reason;
  };

  it("cleans a good offer", () => {
    const res = validateNewOffer(input(), NOW, exists);
    expect(res.ok && res.offer).toMatchObject({ institutionName: "DPS Indore", codePrefix: "DPSIND", products: null });
  });

  it("stores Free as value 0, and drops duplicate products", () => {
    const res = validateNewOffer(
      input({ discount: { kind: "free", value: 55 }, products: [course, course, bundle] }),
      NOW,
      exists,
    );
    expect(res.ok && res.offer.discount).toEqual({ kind: "free", value: 0 });
    expect(res.ok && res.offer.products).toEqual([course, bundle]);
  });

  it("refuses each bad field with its own reason", () => {
    expect(reason({ institutionName: "D" })).toBe("bad_institution");
    expect(reason({ institutionName: "A".repeat(81) })).toBe("bad_institution");
    expect(reason({ institutionName: "<b>DPS</b>" })).toBe("bad_institution");
    expect(reason({ discount: { kind: "percent", value: 0 } })).toBe("bad_percent");
    expect(reason({ discount: { kind: "percent", value: 100 } })).toBe("bad_percent");
    expect(reason({ discount: { kind: "percent", value: 12.5 } })).toBe("bad_percent");
    expect(reason({ discount: { kind: "fixed", value: 99 } })).toBe("bad_fixed");
    expect(reason({ products: [] })).toBe("bad_products");
    expect(reason({ products: [{ kind: "course", slug: "nope" }] })).toBe("bad_products");
    expect(reason({ endsAt: START })).toBe("bad_dates");
    expect(reason({ startsAt: istDayStart("2026-11-01"), endsAt: istDayEnd("2026-11-30") })).toBe("ends_in_past");
    expect(reason({ count: -1 })).toBe("bad_count");
    expect(reason({ count: 2001 })).toBe("bad_count");
    expect(reason({ count: 1.5 })).toBe("bad_count");
    expect(reason({ codePrefix: "A" })).toBe("bad_prefix");
    expect(reason({ codePrefix: "TOOLONG" })).toBe("bad_prefix");
    expect(reason({ codePrefix: "DP-S" })).toBe("bad_prefix");
  });

  it("allows an empty offer (0 students: codes come from a phone list later, D107)", () => {
    expect(reason({ count: 0 })).toBe("ok");
  });

  it("allows the edges: 1 and 2,000 students, 99%, a one-day offer that started earlier today", () => {
    expect(reason({ count: 1 })).toBe("ok");
    expect(reason({ count: 2000 })).toBe("ok");
    expect(reason({ discount: { kind: "percent", value: 99 } })).toBe("ok");
    expect(reason({ startsAt: istDayStart("2026-12-02"), endsAt: istDayEnd("2026-12-02") })).toBe("ok");
  });
});

describe("offerSummary", () => {
  const products = [
    { kind: "course" as const, title: "Python" },
    { kind: "course" as const, title: "SQL" },
    { kind: "course" as const, title: "Excel" },
  ];
  it("reads like the admin's own sentence", () => {
    expect(
      offerSummary({
        institutionName: "DPS Indore",
        discount: { kind: "percent", value: 40 },
        products,
        startsAt: START,
        endsAt: END,
        count: 200,
      }),
    ).toBe(
      "200 students of DPS Indore get 40% off on 3 courses, from 1 Dec to 15 Dec 2026. Each student gets their own code, which works once.",
    );
  });
  it("words Free, one product, all products and one student", () => {
    expect(
      offerSummary({
        institutionName: "IIT Delhi",
        discount: { kind: "free", value: 0 },
        products: [{ kind: "course", title: "Python" }],
        startsAt: START,
        endsAt: istDayEnd("2026-12-01"),
        count: 1,
      }),
    ).toBe(
      "1 student of IIT Delhi gets Python free, on 1 Dec 2026. The student gets their own code, which works once.",
    );
    expect(productsText(null)).toBe("all courses and bundles");
    expect(
      offerSummary({
        institutionName: "DPS Indore",
        discount: { kind: "free", value: 0 },
        products: null,
        startsAt: START,
        endsAt: END,
        count: 0,
      }),
    ).toBe(
      "Students of DPS Indore get all courses and bundles free, from 1 Dec to 15 Dec 2026. No codes yet: add students from a phone list, or generate codes, on the offer's page.",
    );
    expect(productsText([...products, { kind: "bundle", title: "Data" }])).toBe("4 courses and bundles");
  });
});
