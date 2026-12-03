// Helpers for the Playwright tests. They talk to the TEST database only (assertTestDbUrl refuses anything else).
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { Pool } from "pg";
import { assertTestDbUrl } from "./test-db";

/**
 * Numbers that become admins on the e2e server. Each Playwright project and each `--repeat-each` round gets its own,
 * because a number can only ask for a code every 30 seconds and five times a day.
 */
export const E2E_ADMIN_PHONES = Array.from({ length: 8 }, (_, i) => `900000000${i + 1}`);

export function e2eAdminPhone(projectName: string, repeatEachIndex: number): string {
  const projectIndex = projectName === "mobile" ? 0 : 1;
  const phone = E2E_ADMIN_PHONES[projectIndex * 4 + repeatEachIndex];
  if (!phone) throw new Error("--repeat-each is limited to 4 rounds; add more numbers to E2E_ADMIN_PHONES");
  return phone;
}

let pool: Pool | undefined;
function db(): Pool {
  pool ??= new Pool({
    connectionString: assertTestDbUrl(process.env.TEST_DATABASE_URL),
    max: 2,
    idleTimeoutMillis: 1000,
  });
  return pool;
}

/** A valid, random Indian mobile number (10 digits, first digit 6-9) that no other test is using. */
export function newLearnerPhone(): string {
  return `9${String(randomInt(0, 1_000_000_000)).padStart(9, "0")}`;
}

/** The 6-digit code the server just "sent". The fake SMS only logs it; Better Auth keeps it in `auth_verification`. */
export async function latestOtp(nationalNumber: string): Promise<string> {
  const identifier = `+91${nationalNumber}`;
  for (let attempt = 0; attempt < 25; attempt++) {
    const { rows } = await db().query<{ value: string }>(
      `select value from auth_verification where identifier = $1 order by "createdAt" desc limit 1`,
      [identifier],
    );
    const code = rows[0]?.value.split(":")[0];
    if (code && /^\d{6}$/.test(code)) return code;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`no OTP found for ${identifier}`);
}

/**
 * Start of every run: forget what earlier runs left behind so it cannot block this run. The per-IP and per-number
 * counters go, and the fixed admin numbers' unfinished quizzes are closed (learners get a fresh number each test, but
 * the admins are the same every run: a run stopped mid-quiz would otherwise greet every later run with "Welcome back"
 * instead of the first question). Closed, not deleted: the same as a learner tapping "Start again".
 */
export async function resetBetweenRuns(): Promise<void> {
  await db().query("truncate auth_rate_limit, auth_otp_throttle");
  await db().query(
    `update chat_attempts set status = 'abandoned'
     where status = 'in_progress' and user_id in (select id from auth_user where "phoneNumber" = any($1))`,
    [E2E_ADMIN_PHONES.map((phone) => `+91${phone}`)],
  );
  await pool?.end();
  pool = undefined;
}

export type LeadRow = {
  status: string;
  contact_role: string;
  preferred_time: string | null;
  consent_version: string;
  alerted_at: Date | null;
};

/** The callback requests saved for a learner's number (national format, as typed at login). */
export async function leadsFor(nationalNumber: string): Promise<LeadRow[]> {
  const { rows } = await db().query<LeadRow>(
    `select status, contact_role, preferred_time, consent_version, alerted_at from leads where phone = $1`,
    [`+91${nationalNumber}`],
  );
  return rows;
}

/**
 * Pretends the learner's last answer was `minutes` ago, so a reload looks like a return after a break (E4-S12). The
 * server measures the break from the saved time, so this is the same as really waiting.
 */
export async function awayFromChat(nationalNumber: string, minutes: number): Promise<void> {
  await db().query(
    `update chat_attempts set last_answer_at = now() - make_interval(mins => $2)
     where status = 'in_progress' and user_id = (select id from auth_user where "phoneNumber" = $1)`,
    [`+91${nationalNumber}`, minutes],
  );
}

/**
 * An institution offer (D101) with `count` fresh codes, made straight in the test database (the admin screens have their
 * own spec). Runs from yesterday to next week, India time does not matter at that range. Returns the codes as printed.
 */
export async function createOfferCodes(opts: {
  kind: "percent" | "fixed" | "free";
  value: number;
  products: string[] | null;
  count: number;
}): Promise<string[]> {
  const prefix = `E2E${randomInt(0, 1000)}`.slice(0, 6);
  const { rows } = await db().query<{ id: string }>(
    `insert into offers (institution_name, discount_kind, discount_value, product_refs, starts_at, ends_at, code_prefix)
     values ($1, $2, $3, $4, now() - interval '1 day', now() + interval '7 days', $5) returning id`,
    [`E2E Institution ${prefix}`, opts.kind, opts.value, opts.products, prefix],
  );
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  const codes = Array.from(
    { length: opts.count },
    () => prefix + Array.from({ length: 6 }, () => alphabet[randomInt(0, alphabet.length)]).join(""),
  );
  for (const code of codes) {
    await db().query(`insert into offer_codes (offer_id, code) values ($1, $2)`, [rows[0]!.id, code]);
  }
  return codes.map((code) => `${prefix}-${code.slice(prefix.length)}`);
}

/**
 * Removes the offer bar (D104). It is one row for the whole site, so the spec that sets it removes it again: a failed
 * run must never leave a live bar (and its checkout suggestion) on every page of later tests.
 */
export async function resetOfferBar(): Promise<void> {
  await db().query("delete from offer_bar");
}

/**
 * Makes an email + password admin the way the team does: by running `npm run admin:create`, against the TEST database.
 * Returns the address (random, so tests never collide) and the password the script printed.
 */
export function createEmailAdmin(): { email: string; password: string } {
  const email = `e2e-admin-${randomInt(0, 1_000_000_000)}@example.com`;
  // Node with the tsx loader rather than `npx tsx`: Windows cannot spawn `npx` without a shell.
  const args = ["--import", "tsx", "--env-file-if-exists=.env", "scripts/create-admin.ts", email];
  const output = execFileSync(process.execPath, args, {
    env: { ...process.env, DATABASE_URL: assertTestDbUrl(process.env.TEST_DATABASE_URL) },
    encoding: "utf8",
  });
  const password = /Password \(shown once\): (\S+)/.exec(output)?.[1];
  if (!password) throw new Error("create-admin printed no password");
  return { email, password };
}
