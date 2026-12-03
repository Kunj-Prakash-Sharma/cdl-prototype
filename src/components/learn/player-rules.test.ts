import { describe, expect, it } from "vitest";
import { keyAction, nextSpeed, playGate, seekTarget, speedLabel } from "./player-rules";

describe("nextSpeed", () => {
  it("goes 1x, 1.25x, 1.5x, 2x and round again", () => {
    expect(nextSpeed(1)).toBe(1.25);
    expect(nextSpeed(1.25)).toBe(1.5);
    expect(nextSpeed(1.5)).toBe(2);
    expect(nextSpeed(2)).toBe(1);
  });
  it("starts again at 1x from a speed it does not know", () => {
    expect(nextSpeed(0.5)).toBe(1);
    expect(nextSpeed(Number.NaN)).toBe(1);
  });
  it("labels", () => expect(speedLabel(1.25)).toBe("1.25x"));
});

describe("seekTarget", () => {
  it("jumps by the step inside the video", () => {
    expect(seekTarget(30, 10, 100)).toBe(40);
    expect(seekTarget(30, -10, 100)).toBe(20);
  });
  it("never goes before the start or past the end", () => {
    expect(seekTarget(4, -10, 100)).toBe(0);
    expect(seekTarget(95, 10, 100)).toBe(100);
  });
  it("copes with an unknown length", () => {
    expect(seekTarget(5, 10, Number.NaN)).toBe(15);
    expect(seekTarget(5, -10, 0)).toBe(0);
  });
});

describe("keyAction", () => {
  it("maps the documented keys", () => {
    expect(keyAction(" ")).toBe("toggle");
    expect(keyAction("k")).toBe("toggle");
    expect(keyAction("K")).toBe("toggle");
    expect(keyAction("ArrowLeft")).toBe("back");
    expect(keyAction("j")).toBe("back");
    expect(keyAction("ArrowRight")).toBe("forward");
    expect(keyAction("L")).toBe("forward");
    expect(keyAction("m")).toBe("mute");
    expect(keyAction("f")).toBe("fullscreen");
  });
  it("ignores everything else", () => {
    for (const key of ["Enter", "Tab", "a", "ArrowUp", "Escape", ""]) expect(keyAction(key)).toBeNull();
  });
});

describe("playGate", () => {
  it("plays a preview for everyone, logged in or not", () => {
    expect(playGate({ loggedIn: false, owned: false, isPreview: true })).toBe("play");
    expect(playGate({ loggedIn: true, owned: false, isPreview: true })).toBe("play");
  });
  it("plays a paid lesson for an owner", () => {
    expect(playGate({ loggedIn: true, owned: true, isPreview: false })).toBe("play");
  });
  it("asks a logged-out visitor to log in on a paid lesson", () => {
    expect(playGate({ loggedIn: false, owned: false, isPreview: false })).toBe("login");
  });
  it("shows the buy panel to a logged-in learner without the course", () => {
    expect(playGate({ loggedIn: true, owned: false, isPreview: false })).toBe("buy");
  });
});
