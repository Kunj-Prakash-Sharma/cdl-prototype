/**
 * The caller's IP from `x-forwarded-for`, for rate limits on logged-out calls. Each proxy in front of the app appends
 * the address it received the request from, so with `trustedHops` proxies the client is the entry that many places
 * from the end (CloudFront + ALB = 2: CloudFront appends the viewer, the ALB appends the CloudFront edge). Entries
 * further left are whatever the client sent and are never trusted. Null when there is no usable header (local dev).
 */
export function clientIp(forwardedFor: string | null | undefined, trustedHops: number): string | null {
  const entries = (forwardedFor ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (entries.length === 0) return null;
  // Fewer entries than proxies: the request skipped one; the leftmost is then the nearest we have to the client.
  return entries.at(-Math.max(1, trustedHops)) ?? entries[0]!;
}
