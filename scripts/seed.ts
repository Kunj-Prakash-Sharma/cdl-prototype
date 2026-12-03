// Seeds local/dev data. Fills in as modules land. Never run against production.
//   npm run db:seed    safe to run again: existing rows are left as they are
import { parseEnv } from "@/lib/env-schema";

const env = parseEnv();
if (env.NODE_ENV === "production") {
  console.error("seed: refusing to run in production");
  process.exit(1);
}

// The local offer bar (D104): the New Year coupon, 25% off any course or bundle until the end of 15 Jan 2027, India time
// (midnight IST = 18:30 UTC the day before), featured in the top bar. In production an admin makes both in /admin.
const NEW_YEAR = { code: "NEWYEAR26", kind: "percent", value: 25, endsAt: new Date("2027-01-15T18:30:00Z") } as const;
const NEW_YEAR_BAR = { leadText: "New Year offer:", highlight: "25% off every course" };

async function main() {
  // Imported after the production check, so nothing connects before it.
  const { db } = await import("@/lib/db");
  const { eq } = await import("drizzle-orm");
  const { coupons, offerBar } = await import("@/db/schema");

  const added = await db.insert(coupons).values(NEW_YEAR).onConflictDoNothing().returning({ code: coupons.code });
  console.log(added.length ? `seed: coupon ${NEW_YEAR.code} added` : `seed: coupon ${NEW_YEAR.code} already there`);

  // Only when there is no bar yet: a bar you changed in /admin/coupons/bar is kept.
  const [coupon] = await db.select({ id: coupons.id }).from(coupons).where(eq(coupons.code, NEW_YEAR.code));
  const bar = await db
    .insert(offerBar)
    .values({ id: 1, enabled: true, couponId: coupon!.id, ...NEW_YEAR_BAR })
    .onConflictDoNothing()
    .returning({ id: offerBar.id });
  console.log(bar.length ? "seed: offer bar added" : "seed: offer bar already there");

  await db.$client.end();
}

main().catch((err) => {
  console.error("seed: failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
