// Day maths for the "erased in N days" and "older video until" labels. Pure: the page passes `nowIso` (taken once on the
// server), so server and browser always print the same thing.

const DAY_MS = 86_400_000;
/** Anything erasing within this many days is highlighted amber. */
export const SOON_DAYS = 3;

/** Whole days from now until `iso`, rounded up (a few hours left = 1 day), never below 0. */
export function daysUntil(iso: string, nowIso: string): number {
  return Math.max(0, Math.ceil((Date.parse(iso) - Date.parse(nowIso)) / DAY_MS));
}

export const isSoon = (days: number): boolean => days <= SOON_DAYS;

/** "Erased today", "Erased in 1 day", "Erased in 5 days". */
export function eraseLabel(days: number): string {
  return days === 0 ? "Erased today" : `Erased in ${days} ${days === 1 ? "day" : "days"}`;
}

export type TrashSummary = { count: number; soonestDays: number | null; soonestCount: number };

/** For the header chip: how many lessons are in Trash and how many of them go on the soonest erase day. */
export function summariseTrash(items: { eraseOn: string }[], nowIso: string): TrashSummary {
  if (items.length === 0) return { count: 0, soonestDays: null, soonestCount: 0 };
  const days = items.map((i) => daysUntil(i.eraseOn, nowIso));
  const soonestDays = Math.min(...days);
  return { count: items.length, soonestDays, soonestCount: days.filter((d) => d === soonestDays).length };
}
