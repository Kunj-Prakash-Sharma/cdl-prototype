"use client";

import { useSyncExternalStore } from "react";

/**
 * Local, demo-only state for the SAMPLE courses. Everything lives in localStorage. Purchases are NOT here: ownership
 * comes from the server (commerce entitlements), and real courses keep their progress in the database. Only the lesson
 * progress of the sample courses stays here, without a backend. (The old prototype quiz state was removed: the chat is
 * the real one in modules/chat.)
 */

export type AppState = {
  version: 1;
  progress: Record<string, string[]>;
};

const STORAGE_KEY = "self-cdl-demo-v1";

const DEFAULT_STATE: AppState = {
  version: 1,
  progress: {},
};

let state: AppState = DEFAULT_STATE;
let loaded = false;
const listeners = new Set<() => void>();

function readStorage(): AppState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (parsed.version !== 1) return DEFAULT_STATE;
    // Only the progress is kept; fields an older version saved (quiz answers) are dropped.
    return { ...DEFAULT_STATE, progress: parsed.progress ?? {} };
  } catch {
    return DEFAULT_STATE;
  }
}

function ensureLoaded() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  state = readStorage();
}

function emit() {
  listeners.forEach((l) => l());
}

function onStorage(e: StorageEvent) {
  if (e.key !== STORAGE_KEY) return;
  state = readStorage();
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot() {
  ensureLoaded();
  return state;
}

function getServerSnapshot() {
  return DEFAULT_STATE;
}

function setAppState(update: (s: AppState) => AppState) {
  ensureLoaded();
  state = update(state);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Storage can be unavailable (private mode); the session still works in memory.
  }
  emit();
}

export function useAppState() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export const actions = {
  completeLesson(slug: string, lessonId: string) {
    setAppState((s) => {
      const done = s.progress[slug] ?? [];
      if (done.includes(lessonId)) return s;
      return { ...s, progress: { ...s.progress, [slug]: [...done, lessonId] } };
    });
  },
};
