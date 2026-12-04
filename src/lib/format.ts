const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export function formatPrice(amount: number) {
  return `₹${inr.format(amount)}`;
}

const inrPaise = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** An amount in integer paise, exactly: "₹1,799" for whole rupees, "₹1,799.10" when there are paise. */
export function formatPaise(paise: number) {
  return paise % 100 === 0 ? formatPrice(paise / 100) : `₹${inrPaise.format(paise / 100)}`;
}

export function formatCompact(n: number) {
  if (n < 1000) return String(n);
  return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
}

export function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function formatClock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Course length in plain words: "1 hr", "2.5 hrs". Empty for no length, so a course with no video shows no hours. */
export function formatHours(hours: number) {
  if (!(hours > 0)) return "";
  return `${hours} ${hours === 1 ? "hr" : "hrs"}`;
}

export function cn(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

/** File size in plain words: "340 KB", "4.2 MB". */
export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** A calendar day in plain words ("30 Nov 2026"). Fixed locale and time zone so the server and the browser print the same text. */
export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** A calendar day without the year ("5 Dec"), for short labels. Same fixed locale and time zone as `formatDate`. */
export function formatDateShort(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
