import { connection } from "next/server";
import { OfferBarStrip } from "@/components/site/offer-bar-strip";
import { getOfferBar } from "@/modules/commerce/service";

// The admin's offer bar (D104). Request time only: the clock decides whether its coupon has ended, and nothing reads the
// database at build time. site-shell.tsx streams it in through Suspense (one single-row query per page view). Nothing
// shows when the bar is off or its coupon is switched off, ended or used up.
export async function OfferBar() {
  await connection();
  const bar = await getOfferBar();
  return bar ? <OfferBarStrip {...bar} /> : null;
}
