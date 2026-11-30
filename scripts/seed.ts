// Seeds local/dev data. Fills in as modules land. Never run against production.
//   npm run db:seed    safe to run again: existing rows are left as they are
import { parseEnv } from "@/lib/env-schema";

const env = parseEnv();
if (env.NODE_ENV === "production") {
  console.error("seed: refusing to run in production");
  process.exit(1);
}

async function main() {
  // Imported after the production check, so nothing connects before it.
  const { db } = await import("@/lib/db");
  const { coupons } = await import("@/db/schema");
  const { sampleOffer } = await import("@/content/samples");

  // The offer bar's code as a real coupon (D84, sample content D92): 25% off any course or bundle until the end of
  // 15 Jan 2027, India time. Without it the course page shows no "with code" price.
  if (sampleOffer) {
    const added = await db
      .insert(coupons)
      .values({
        code: sampleOffer.code,
        kind: "percent",
        value: 25,
        endsAt: new Date("2027-01-15T18:30:00Z"),
      })
      .onConflictDoNothing()
      .returning({ code: coupons.code });
    console.log(
      added.length ? `seed: coupon ${sampleOffer.code} added` : `seed: coupon ${sampleOffer.code} already there`,
    );
  }
  await db.$client.end();
}

main().catch((err) => {
  console.error("seed: failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
