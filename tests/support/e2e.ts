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

/**
 * Gives a lesson a video history without uploading (the test browser cannot decode an MP4 to read its length): one
 * expired upload (file erased), one previous (restorable) and one live. Looks the lesson up by its exact title.
 */
export async function seedVideoHistory(lessonTitle: string): Promise<void> {
  const { rows } = await db().query<{ id: string }>(`select id from lessons where title = $1 and deleted_at is null`, [lessonTitle]);
  const lessonId = rows[0]?.id;
  if (!lessonId) throw new Error(`no lesson titled ${lessonTitle}`);
  const day = 24 * 60 * 60 * 1000;
  const insert = async (ageDays: number, durationSec: number, replacedAgoDays: number | null, purged: boolean) => {
    const at = new Date(Date.now() - ageDays * day);
    const { rows: made } = await db().query<{ id: string }>(
      `insert into videos (lesson_id, provider, provider_ref, state, declared_size_bytes, size_bytes, duration_sec, fast_start, replaced_at, purged_at, created_at, ready_at)
       values ($1, 'fake', $2, 'ready', 5000000, 5000000, $3, true, $4, $5, $6, $6) returning id`,
      [
        lessonId,
        `e2e/${lessonId}/${ageDays}`,
        durationSec,
        replacedAgoDays === null ? null : new Date(Date.now() - replacedAgoDays * day),
        purged ? at : null,
        at,
      ],
    );
    return made[0]!.id;
  };
  await insert(3, 100, 2, true);
  await insert(2, 200, 1, false);
  const live = await insert(1, 300, null, false);
  await db().query(`update lessons set current_video_id = $1 where id = $2`, [live, lessonId]);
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
 * Pretends the helpline-stop cooldown has run out (every stop is moved back an hour), so "Start again" can be tested
 * without waiting. The server measures the cooldown from the saved time, so this is the same as really waiting.
 */
export async function endStopCooldown(): Promise<void> {
  await db().query(`update chat_attempts set stopped_at = now() - interval '1 hour' where stopped_at is not null`);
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
