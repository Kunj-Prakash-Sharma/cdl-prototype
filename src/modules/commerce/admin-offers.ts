// Pure helpers for the admin offer screens (D101): turn raw URL params into safe filters. No database, no Next.
import type { CodeState } from "./types";

export const OFFERS_PAGE_SIZE = 20;
export const CODES_PAGE_SIZE = 50;
const MAX_QUERY_LENGTH = 80;
const MAX_PAGE = 10_000;

type Param = string | string[] | undefined;
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

const pageOf = (value: Param) => {
  const raw = Number.parseInt(first(value) ?? "1", 10);
  return Number.isFinite(raw) ? Math.min(Math.max(raw, 1), MAX_PAGE) : 1;
};

export type OfferListFilters = { q: string; page: number };

/** The offers list: the search text (an institution name or one code), trimmed and capped, and the page. */
export function parseOfferListFilters(params: { q?: Param; page?: Param }): OfferListFilters {
  return { q: (first(params.q) ?? "").trim().slice(0, MAX_QUERY_LENGTH), page: pageOf(params.page) };
}

export type CodeStateFilter = "all" | CodeState;
const CODE_FILTERS: readonly CodeStateFilter[] = ["all", "unused", "reserved", "used", "cancelled"];
export type CodeListFilters = { state: CodeStateFilter; page: number };

/** The codes list on an offer's page: an unknown state becomes "all", a bad page becomes 1. */
export function parseCodeListFilters(params: { state?: Param; page?: Param }): CodeListFilters {
  const raw = first(params.state) ?? "all";
  return {
    state: (CODE_FILTERS as readonly string[]).includes(raw) ? (raw as CodeStateFilter) : "all",
    page: pageOf(params.page),
  };
}

/** Which batch to print: a positive whole number, or null for every batch. */
export function parseBatch(value: Param): number | null {
  const raw = Number.parseInt(first(value) ?? "", 10);
  return Number.isInteger(raw) && raw >= 1 && raw <= 1000 ? raw : null;
}

export const pageCount = (total: number, pageSize: number) => Math.max(1, Math.ceil(total / pageSize));
