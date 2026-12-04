// Small pure rules for the custom player controls (docs/specs/course-content.md, section 7), so they can be tested
// without a browser. The component is player-controls.tsx.

export const SPEEDS = [1, 1.25, 1.5, 2] as const;
export type Speed = (typeof SPEEDS)[number];
/** Seconds the back and forward buttons and the arrow keys jump. */
export const SEEK_STEP_SEC = 10;
/** The controls fade away after this long without a move, a tap or a key, while the video plays. */
export const CONTROLS_IDLE_MS = 3000;

/** The speed after `current` in 1x, 1.25x, 1.5x, 2x, then round to 1x. Anything unknown starts again at 1x. */
export function nextSpeed(current: number): Speed {
  const at = SPEEDS.findIndex((s) => s === current);
  return SPEEDS[(at + 1) % SPEEDS.length]!;
}

export const speedLabel = (speed: number): string => `${speed}x`;

/** A seek target kept inside the video. With an unknown length (NaN, 0) only the lower bound applies. */
export function seekTarget(current: number, delta: number, duration: number): number {
  const target = current + delta;
  const upper = Number.isFinite(duration) && duration > 0 ? duration : Number.POSITIVE_INFINITY;
  return Math.min(Math.max(0, target), upper);
}

export type KeyAction = "toggle" | "back" | "forward" | "mute" | "fullscreen";

/** What a key does on the player: Space and K play or pause, arrows (and J, L) jump 10 s, M mutes, F goes full screen. */
export function keyAction(key: string): KeyAction | null {
  switch (key) {
    case " ":
    case "k":
    case "K":
      return "toggle";
    case "ArrowLeft":
    case "j":
    case "J":
      return "back";
    case "ArrowRight":
    case "l":
    case "L":
      return "forward";
    case "m":
    case "M":
      return "mute";
    case "f":
    case "F":
      return "fullscreen";
    default:
      return null;
  }
}

export type PlayGate = "play" | "login" | "buy";

/**
 * What the player shows before it asks the server for a video link. A preview plays for everyone. Anyone else who is
 * not logged in is asked to log in (not to buy: they cannot buy before they have an account). A logged-in learner
 * without the course sees the buy panel. The server still checks access again (playback.ts); this only picks the panel.
 */
export function playGate(input: { loggedIn: boolean; owned: boolean; isPreview: boolean }): PlayGate {
  if (input.isPreview || input.owned) return "play";
  return input.loggedIn ? "buy" : "login";
}
