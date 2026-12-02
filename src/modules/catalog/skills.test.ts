import { describe, expect, it } from "vitest";
import {
  buildVocabulary,
  courseSkillsFromLessons,
  effectiveSkills,
  normalizeOutcomes,
  normalizeSkills,
  STARTER_SKILLS,
  suggestSkills,
  type VocabularyEntry,
} from "./skills";

describe("normalizeSkills", () => {
  it("trims, drops empty entries and collapses inner spaces", () => {
    expect(normalizeSkills(["  Public   speaking ", "", "   ", "Teamwork"])).toEqual({
      ok: true,
      skills: ["Public speaking", "Teamwork"],
    });
  });

  it("merges case-insensitive duplicates and keeps the first spelling", () => {
    expect(normalizeSkills(["Resume Writing", "resume  writing", "RESUME WRITING", "Interviews"])).toEqual({
      ok: true,
      skills: ["Resume Writing", "Interviews"],
    });
  });

  it("refuses an empty list, a label that is too short and one that is too long (never cuts)", () => {
    expect(normalizeSkills([])).toEqual({ ok: false, reason: "empty" });
    expect(normalizeSkills(["  ", ""])).toEqual({ ok: false, reason: "empty" });
    expect(normalizeSkills(["A"])).toEqual({ ok: false, reason: "too_short" });
    expect(normalizeSkills(["x".repeat(41)])).toEqual({ ok: false, reason: "too_long" });
    expect(normalizeSkills(["x".repeat(40)])).toMatchObject({ ok: true });
  });

  it("allows 8 skills and refuses 9 (duplicates do not count)", () => {
    const eight = Array.from({ length: 8 }, (_, i) => `Skill ${i}`);
    expect(normalizeSkills(eight)).toMatchObject({ ok: true });
    expect(normalizeSkills([...eight, "skill 0"])).toMatchObject({ ok: true });
    expect(normalizeSkills([...eight, "Skill 8"])).toEqual({ ok: false, reason: "too_many" });
  });
});

describe("suggestSkills", () => {
  const vocabulary = buildVocabulary([], []);

  it("suggests from the title, handling plurals", () => {
    const out = suggestSkills({ title: "Chapter -2 Types of Interviews", description: "", vocabulary });
    expect(out[0]).toBe("Interview skills");
  });

  it("suggests from the description and a keyword list", () => {
    const out = suggestSkills({
      title: "Chapter 1",
      description: "How to lay out your CV for recruiters.",
      vocabulary,
    });
    expect(out).toContain("Resume writing");
  });

  it("needs every word of a label when the entry has no keywords", () => {
    const vocab: VocabularyEntry[] = [{ label: "Resume writing" }];
    expect(suggestSkills({ title: "Resume basics", description: "", vocabulary: vocab })).toEqual([]);
    expect(suggestSkills({ title: "Resume writing basics", description: "", vocabulary: vocab })).toEqual([
      "Resume writing",
    ]);
    expect(suggestSkills({ title: "Writing the resume", description: "", vocabulary: vocab })).toEqual([
      "Resume writing",
    ]);
  });

  it("matches plural against singular in both directions", () => {
    const vocab: VocabularyEntry[] = [{ label: "Interviews" }, { label: "Story" }];
    expect(suggestSkills({ title: "An interview tip", description: "", vocabulary: vocab })).toEqual(["Interviews"]);
    expect(suggestSkills({ title: "Great stories", description: "", vocabulary: vocab })).toEqual(["Story"]);
  });

  it("ranks a title match above a description-only match, and keeps vocabulary order on ties", () => {
    const vocab: VocabularyEntry[] = [{ label: "Alpha" }, { label: "Beta" }, { label: "Gamma" }];
    expect(suggestSkills({ title: "About beta", description: "alpha and gamma too", vocabulary: vocab })).toEqual([
      "Beta",
      "Alpha",
      "Gamma",
    ]);
  });

  it("leaves out skills already chosen (any capitalisation) and caps the list", () => {
    const vocab: VocabularyEntry[] = Array.from({ length: 10 }, (_, i) => ({ label: `Topic${i}` }));
    const text = vocab.map((v) => v.label).join(" ");
    expect(suggestSkills({ title: text, description: "", vocabulary: vocab })).toHaveLength(6);
    expect(suggestSkills({ title: text, description: "", vocabulary: vocab, limit: 3 })).toHaveLength(3);
    expect(suggestSkills({ title: "topic1", description: "", vocabulary: vocab, chosen: ["TOPIC1"] })).toEqual([]);
  });

  it("returns nothing for unrelated text or an empty vocabulary", () => {
    expect(suggestSkills({ title: "Weather report", description: "Sunny", vocabulary })).toEqual([]);
    expect(suggestSkills({ title: "Interviews", description: "", vocabulary: [] })).toEqual([]);
  });

  it("does not offer the same skill twice", () => {
    const vocab: VocabularyEntry[] = [{ label: "Leadership" }, { label: "leadership" }];
    expect(suggestSkills({ title: "Leadership", description: "", vocabulary: vocab })).toEqual(["Leadership"]);
  });
});

describe("buildVocabulary", () => {
  it("puts skills already used first, then the course's own, then the starters, without duplicates", () => {
    const vocab = buildVocabulary(["Interview skills", "Negotiation"], ["negotiation", "Etiquette"]);
    const labels = vocab.map((v) => v.label);
    expect(labels.slice(0, 3)).toEqual(["Interview skills", "Negotiation", "Etiquette"]);
    expect(labels.filter((l) => l.toLowerCase() === "interview skills")).toHaveLength(1);
    expect(labels.length).toBe(3 + STARTER_SKILLS.length - 1);
  });
});

describe("courseSkillsFromLessons", () => {
  it("is the union in first-seen order, merging case-insensitive duplicates (first spelling wins)", () => {
    expect(courseSkillsFromLessons([["Interview skills", "Teamwork"], ["teamwork", "Resume writing"], []])).toEqual([
      "Interview skills",
      "Teamwork",
      "Resume writing",
    ]);
  });

  it("caps at 12 and returns nothing for no lessons", () => {
    const many = Array.from({ length: 20 }, (_, i) => `Skill ${i}`);
    expect(courseSkillsFromLessons([many.slice(0, 8), many.slice(8)])).toEqual(many.slice(0, 12));
    expect(courseSkillsFromLessons([])).toEqual([]);
  });

  it("ignores blank labels", () => {
    expect(courseSkillsFromLessons([["  ", "Teamwork"]])).toEqual(["Teamwork"]);
  });
});

describe("normalizeOutcomes", () => {
  it("trims, collapses spaces and drops empty lines", () => {
    expect(normalizeOutcomes(["  Answer   common questions ", "", "Dress well"])).toEqual({
      ok: true,
      outcomes: ["Answer common questions", "Dress well"],
    });
  });

  it("refuses 0 lines, 9 lines, a line under 3 and a line over 120 (never cuts)", () => {
    expect(normalizeOutcomes(["", "  "])).toEqual({ ok: false, reason: "empty" });
    expect(normalizeOutcomes(Array.from({ length: 9 }, (_, i) => `Line number ${i}`))).toEqual({
      ok: false,
      reason: "too_many",
    });
    expect(normalizeOutcomes(Array.from({ length: 8 }, (_, i) => `Line number ${i}`))).toMatchObject({ ok: true });
    expect(normalizeOutcomes(["ab"])).toEqual({ ok: false, reason: "too_short" });
    expect(normalizeOutcomes(["abc"])).toMatchObject({ ok: true });
    expect(normalizeOutcomes(["x".repeat(121)])).toEqual({ ok: false, reason: "too_long" });
    expect(normalizeOutcomes(["x".repeat(120)])).toMatchObject({ ok: true });
  });
});

describe("effectiveSkills", () => {
  const none = new Set<string>();
  it("auto-selects suggestions in the Add dialog, after the admin's own choices", () => {
    expect(
      effectiveSkills({ manual: ["Poise"], suggested: ["Teamwork", "Networking"], dismissed: none, autoSelect: true }),
    ).toEqual(["Poise", "Teamwork", "Networking"]);
  });

  it("does not bring back a dismissed suggestion, whatever its spelling", () => {
    const dismissed = new Set(["teamwork"]);
    expect(effectiveSkills({ manual: [], suggested: ["Teamwork", "Networking"], dismissed, autoSelect: true })).toEqual(
      ["Networking"],
    );
    expect(effectiveSkills({ manual: [], suggested: ["TEAMWORK"], dismissed, autoSelect: true })).toEqual([]);
  });

  it("never auto-selects in the Edit dialog", () => {
    expect(effectiveSkills({ manual: ["Poise"], suggested: ["Teamwork"], dismissed: none, autoSelect: false })).toEqual(
      ["Poise"],
    );
  });

  it("merges duplicates, keeps the first spelling, and stops at 8 with manual choices first", () => {
    const manual = Array.from({ length: 7 }, (_, i) => `Mine ${i}`);
    expect(
      effectiveSkills({ manual: ["Teamwork", "teamwork"], suggested: ["TEAMWORK"], dismissed: none, autoSelect: true }),
    ).toEqual(["Teamwork"]);
    expect(effectiveSkills({ manual, suggested: ["A1", "B2", "C3"], dismissed: none, autoSelect: true })).toEqual([
      ...manual,
      "A1",
    ]);
  });
});

describe("buildVocabulary and starters", () => {
  it("a used skill that is also a starter keeps the starter's keywords (and the used spelling)", () => {
    const vocabulary = buildVocabulary(["body language"]);
    const entry = vocabulary.find((v) => v.label.toLowerCase() === "body language")!;
    expect(entry.label).toBe("body language");
    expect(entry.keywords).toContain("posture");
    expect(vocabulary.filter((v) => v.label.toLowerCase() === "body language")).toHaveLength(1);
    expect(
      suggestSkills({ title: "Standing tall", description: "Good posture matters in a room.", vocabulary }),
    ).toContain("body language");
  });
});
