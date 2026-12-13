/**
 * Desk pet behavior — mirrors Swift `CompanionPetBehavior.swift`.
 *
 * The runtime owns the mood (`agent/presentation/companion-mood.ts`, wire key
 * `companionMood`). This module only adds client animation timing on top of
 * it: a celebration when a busy run settles, dozing off after a quiet spell,
 * and a squish when the user pets the cup. Rendering lives in
 * `features/chat/CompanionPet.tsx`.
 */

import { uiText } from "../i18n/ui-text.js";

export type CompanionPetMood = "idle" | "thinking" | "working" | "writing" | "waiting" | "failed";
export type CompanionPetPose = CompanionPetMood | "celebrating" | "sleeping";

export const COMPANION_CELEBRATION_MS = 2_400;
export const COMPANION_SLEEP_AFTER_MS = 180_000;
export const COMPANION_PAT_MS = 900;

const MOODS: ReadonlySet<string> = new Set([
  "idle",
  "thinking",
  "working",
  "writing",
  "waiting",
  "failed"
]);

export const COMPANION_POSE_LABEL: Record<CompanionPetPose, string> = {
  idle: uiText("app.domain.pet.idle"),
  thinking: uiText("app.domain.pet.thinking"),
  working: uiText("app.domain.pet.working"),
  writing: uiText("app.domain.pet.writing"),
  waiting: uiText("app.domain.pet.waiting"),
  failed: uiText("app.domain.pet.failed"),
  celebrating: uiText("app.domain.pet.celebrating"),
  sleeping: uiText("app.domain.pet.sleeping")
};

/** Unknown or missing wire values (older runtime) rest instead of guessing. */
export function readCompanionMood(raw: unknown): CompanionPetMood {
  return typeof raw === "string" && MOODS.has(raw) ? (raw as CompanionPetMood) : "idle";
}

export interface CompanionPetBehavior {
  mood: CompanionPetMood;
  moodSince: number;
  celebrateUntil: number | null;
  lastPat: number | null;
}

function isBusy(mood: CompanionPetMood): boolean {
  return mood === "thinking" || mood === "working" || mood === "writing";
}

export function initialCompanionBehavior(
  mood: CompanionPetMood,
  now: number
): CompanionPetBehavior {
  return { mood, moodSince: now, celebrateUntil: null, lastPat: null };
}

export function observeCompanionMood(
  behavior: CompanionPetBehavior,
  next: CompanionPetMood,
  now: number
): CompanionPetBehavior {
  if (next === behavior.mood) return behavior;
  // Only a busy run that settles cleanly earns a celebration; a failure or a
  // question for the user never does, and new work cancels it.
  const celebrateUntil =
    isBusy(behavior.mood) && next === "idle" ? now + COMPANION_CELEBRATION_MS : null;
  return { ...behavior, mood: next, moodSince: now, celebrateUntil };
}

/** Petting also wakes a napping cup. */
export function patCompanion(behavior: CompanionPetBehavior, now: number): CompanionPetBehavior {
  return {
    ...behavior,
    lastPat: now,
    moodSince: behavior.mood === "idle" ? now : behavior.moodSince
  };
}

export function resolveCompanionPose(
  behavior: CompanionPetBehavior,
  now: number
): CompanionPetPose {
  if (behavior.celebrateUntil !== null && now < behavior.celebrateUntil) return "celebrating";
  if (behavior.mood === "idle" && now - behavior.moodSince >= COMPANION_SLEEP_AFTER_MS) {
    return "sleeping";
  }
  return behavior.mood;
}

export function isCompanionPatting(behavior: CompanionPetBehavior, now: number): boolean {
  return (
    behavior.lastPat !== null &&
    now >= behavior.lastPat &&
    now - behavior.lastPat < COMPANION_PAT_MS
  );
}

/** Next instant the pose or pat state changes on its own; null when stable. */
export function nextCompanionChangeAt(behavior: CompanionPetBehavior, now: number): number | null {
  const candidates: number[] = [];
  if (behavior.celebrateUntil !== null && behavior.celebrateUntil > now) {
    candidates.push(behavior.celebrateUntil);
  }
  if (behavior.lastPat !== null && behavior.lastPat + COMPANION_PAT_MS > now) {
    candidates.push(behavior.lastPat + COMPANION_PAT_MS);
  }
  const sleepAt = behavior.moodSince + COMPANION_SLEEP_AFTER_MS;
  if (behavior.mood === "idle" && sleepAt > now) candidates.push(sleepAt);
  return candidates.length > 0 ? Math.min(...candidates) : null;
}
