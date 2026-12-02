// Pure helpers for the admin purchases list (D100): turn raw URL params into safe filters. No database, no Next.

import { ORDER_STATUSES, type OrderStatus } from "./types";

export const ORDERS_PAGE_SIZE = 20;
const MAX_QUERY_LENGTH = 64;
const MAX_PAGE = 10_000;

export type OrderStatusFilter = "all" | OrderStatus;
export type OrderFilters = { status: OrderStatusFilter; q: string; page: number };

type Param = string | string[] | undefined;
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

/** Never trusts the URL: unknown statuses become "all", bad pages become 1, the search text is trimmed and capped. */
export function parseOrderFilters(params: { status?: Param; q?: Param; page?: Param }): OrderFilters {
  const statusRaw = first(params.status);
  const status: OrderStatusFilter = (ORDER_STATUSES as readonly string[]).includes(statusRaw ?? "")
    ? (statusRaw as OrderStatus)
    : "all";
  const q = (first(params.q) ?? "").trim().slice(0, MAX_QUERY_LENGTH);
  const pageRaw = Number.parseInt(first(params.page) ?? "1", 10);
  const page = Number.isFinite(pageRaw) ? Math.min(Math.max(pageRaw, 1), MAX_PAGE) : 1;
  return { status, q, page };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What the search box text can match, all exact: a gateway payment or order id as typed, our order id (only when it is a
 * uuid, so Postgres never sees a malformed one), or a coupon code (stored uppercase).
 */
export function orderSearchTerms(q: string): { ref: string; orderId: string | null; couponCode: string } | null {
  if (q === "") return null;
  return { ref: q, orderId: UUID.test(q) ? q.toLowerCase() : null, couponCode: q.toUpperCase() };
}

export function orderPageCount(total: number, pageSize = ORDERS_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(total / pageSize));
}
