// Making institution codes (D105). Server only: it needs a cryptographically secure random source, so a code cannot be
// predicted from the ones on other slips.
import { randomInt } from "node:crypto";
import { CODE_ALPHABET, CODE_RANDOM_LENGTH } from "./offers";

export type RandomInt = (max: number) => number;

/** The random part of a code: CODE_RANDOM_LENGTH characters from the look-alike-free alphabet. */
export function randomPart(rand: RandomInt = randomInt): string {
  let out = "";
  for (let i = 0; i < CODE_RANDOM_LENGTH; i++) out += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
  return out;
}

/**
 * `count` new canonical codes (prefix + random part, no dash), all different from each other and from `taken`. The
 * database's unique index is the final word; the caller retries for any it refuses.
 */
export function generateCodes(
  prefix: string,
  count: number,
  taken: ReadonlySet<string> = new Set(),
  rand: RandomInt = randomInt,
): string[] {
  const codes = new Set<string>();
  // A bad random source (a test stub) must not loop forever.
  for (let tries = 0; codes.size < count && tries < count * 20; tries++) {
    const code = prefix + randomPart(rand);
    if (!taken.has(code)) codes.add(code);
  }
  return [...codes];
}
