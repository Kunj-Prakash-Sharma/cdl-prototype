// Skill labels on lessons and the suggestions shown while an admin writes a lesson (docs/specs/course-content.md).
// Pure functions, no server code: the admin dialog runs them in the browser, the services run them again on save.
import {
  MAX_COURSE_SKILLS,
  MAX_OUTCOMES,
  MAX_SKILLS,
  MAX_SUGGESTIONS,
  OUTCOME_MAX_LENGTH,
  OUTCOME_MIN_LENGTH,
  SKILL_MAX_LENGTH,
  SKILL_MIN_LENGTH,
} from "./content-rules";

export type SkillsResult =
  { ok: true; skills: string[] } | { ok: false; reason: "empty" | "too_many" | "too_short" | "too_long" };

/** Trims and collapses inner spaces. */
export const cleanSkill = (raw: string): string => raw.replace(/\s+/g, " ").trim();

/** The key two spellings share: "Resume Writing" and "resume  writing" are the same skill. */
export const skillKey = (skill: string): string => cleanSkill(skill).toLowerCase();

/**
 * Cleans a list of skills: trims, drops empty entries, merges case-insensitive duplicates (the first spelling wins),
 * then checks the limits. A label that is too short or too long is refused, never cut.
 */
export function normalizeSkills(list: readonly string[]): SkillsResult {
  const seen = new Set<string>();
  const skills: string[] = [];
  for (const raw of list) {
    const skill = cleanSkill(raw);
    if (skill === "") continue;
    if (skill.length < SKILL_MIN_LENGTH) return { ok: false, reason: "too_short" };
    if (skill.length > SKILL_MAX_LENGTH) return { ok: false, reason: "too_long" };
    const key = skillKey(skill);
    if (seen.has(key)) continue;
    seen.add(key);
    skills.push(skill);
  }
  if (skills.length === 0) return { ok: false, reason: "empty" };
  if (skills.length > MAX_SKILLS) return { ok: false, reason: "too_many" };
  return { ok: true, skills };
}

/** One known skill. `keywords` (any one appearing is enough) default to all the words of the label (all must appear). */
export type VocabularyEntry = { label: string; keywords?: readonly string[] };

/** A small starter list so a brand-new course still gets suggestions. Skills already used on lessons are added to it. */
export const STARTER_SKILLS: readonly VocabularyEntry[] = [
  { label: "Interview skills", keywords: ["interview", "interviews", "interviewer"] },
  { label: "Resume writing", keywords: ["resume", "cv"] },
  { label: "Public speaking", keywords: ["speaking", "speech", "stage"] },
  { label: "Communication", keywords: ["communication", "communicate"] },
  { label: "Group discussion", keywords: ["discussion", "gd"] },
  { label: "LinkedIn", keywords: ["linkedin"] },
  { label: "Leadership", keywords: ["leadership", "leader"] },
  { label: "Presentation skills", keywords: ["presentation", "present"] },
  { label: "Self-introduction", keywords: ["introduction", "introduce"] },
  { label: "Body language", keywords: ["posture", "gesture", "body"] },
  { label: "Teamwork", keywords: ["teamwork", "team"] },
  { label: "Problem solving", keywords: ["problem"] },
  { label: "Networking", keywords: ["networking", "network"] },
  { label: "Storytelling", keywords: ["story", "storytelling"] },
];

/** Lower-case words with a simple plural stripped ("interviews" -> "interview", "stories" -> "story"). */
function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map((w) => {
    if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
    return w;
  });
}

/**
 * Skills to suggest for a lesson, from the title and description. Matching: an entry is suggested when any of its
 * keywords appears (or, with no keywords, when every word of its label does). A match in the title counts double.
 * Entries already chosen are left out. At most `limit` are returned, best first; ties keep the vocabulary order.
 */
export function suggestSkills(input: {
  title: string;
  description: string;
  vocabulary: readonly VocabularyEntry[];
  chosen?: readonly string[];
  limit?: number;
}): string[] {
  const titleWords = new Set(words(input.title));
  const textWords = new Set([...titleWords, ...words(input.description)]);
  const taken = new Set((input.chosen ?? []).map(skillKey));
  const offered = new Set<string>();
  const scored: { label: string; score: number; order: number }[] = [];

  input.vocabulary.forEach((entry, order) => {
    const label = cleanSkill(entry.label);
    const key = skillKey(label);
    if (label === "" || taken.has(key) || offered.has(key)) return;
    const wanted = entry.keywords?.length ? entry.keywords.flatMap(words) : words(label);
    if (wanted.length === 0) return;
    const hits = entry.keywords?.length
      ? wanted.filter((w) => textWords.has(w))
      : wanted.every((w) => textWords.has(w))
        ? wanted
        : [];
    if (hits.length === 0) return;
    const score = hits.reduce((sum, w) => sum + (titleWords.has(w) ? 2 : 1), 0);
    offered.add(key);
    scored.push({ label, score, order });
  });

  return scored
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, input.limit ?? MAX_SUGGESTIONS)
    .map((s) => s.label);
}

/** Builds the vocabulary: every skill already used on a lesson (in use order), then the course's own, then the starters. */
export function buildVocabulary(used: readonly string[], courseSkills: readonly string[] = []): VocabularyEntry[] {
  const seen = new Set<string>();
  const out: VocabularyEntry[] = [];
  const add = (entry: VocabularyEntry) => {
    const key = skillKey(entry.label);
    if (key === "" || seen.has(key)) return;
    seen.add(key);
    out.push(entry);
  };
  // A skill that is also a starter keeps the starter's keywords, so using it on a lesson never makes it harder to suggest.
  const starters = new Map(STARTER_SKILLS.map((entry) => [skillKey(entry.label), entry]));
  for (const label of [...used, ...courseSkills]) add({ label, keywords: starters.get(skillKey(label))?.keywords });
  for (const entry of STARTER_SKILLS) add(entry);
  return out;
}

/**
 * "Skills you'll build": the union of the skills of the given lessons (the caller passes only PUBLISHED, visible
 * lessons, already in lesson order), de-duplicated case-insensitively, first spelling wins, at most 12.
 */
export function courseSkillsFromLessons(lessonSkills: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const skills of lessonSkills) {
    for (const raw of skills) {
      const skill = cleanSkill(raw);
      const key = skillKey(skill);
      if (key === "" || seen.has(key)) continue;
      seen.add(key);
      out.push(skill);
      if (out.length === MAX_COURSE_SKILLS) return out;
    }
  }
  return out;
}

export type OutcomesResult =
  { ok: true; outcomes: string[] } | { ok: false; reason: "empty" | "too_many" | "too_short" | "too_long" };

/** Cleans the "What you'll learn" lines: collapses spaces, drops empty lines, then checks 1 to 8 lines of 3 to 120 characters. Never cuts a line. */
export function normalizeOutcomes(list: readonly string[]): OutcomesResult {
  const outcomes: string[] = [];
  for (const raw of list) {
    const line = cleanSkill(raw);
    if (line === "") continue;
    if (line.length < OUTCOME_MIN_LENGTH) return { ok: false, reason: "too_short" };
    if (line.length > OUTCOME_MAX_LENGTH) return { ok: false, reason: "too_long" };
    outcomes.push(line);
  }
  if (outcomes.length === 0) return { ok: false, reason: "empty" };
  if (outcomes.length > MAX_OUTCOMES) return { ok: false, reason: "too_many" };
  return { ok: true, outcomes };
}

/**
 * The skills currently chosen in the lesson dialog. `manual` are the ones the admin ticked or typed (they come first,
 * in the order given). With `autoSelect` (the Add dialog) every suggestion the admin has NOT dismissed is chosen too,
 * so suggestions start ticked but never come back after being unticked. Duplicates merge case-insensitively and the
 * list stops at the per-lesson maximum (manual choices win over suggestions).
 */
export function effectiveSkills(input: {
  manual: readonly string[];
  suggested: readonly string[];
  dismissed: ReadonlySet<string>;
  autoSelect: boolean;
  max?: number;
}): string[] {
  const max = input.max ?? MAX_SKILLS;
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (raw: string) => {
    const skill = cleanSkill(raw);
    const key = skillKey(skill);
    if (key === "" || seen.has(key) || out.length >= max) return;
    seen.add(key);
    out.push(skill);
  };
  input.manual.forEach(add);
  if (input.autoSelect) input.suggested.filter((s) => !input.dismissed.has(skillKey(s))).forEach(add);
  return out;
}
