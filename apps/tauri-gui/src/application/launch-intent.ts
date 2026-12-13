/**
 * What onboarding hands the shell it is about to mount: a prompt waiting in
 * the composer ("Try one to start"). Like
 * `persistChatProjectLaunch` it is a one-shot: `initialAppShell` reads it,
 * the shell clears it once mounted, so a relaunch never replays it.
 */

import { defaultStorage, readJson, removeKey, writeJson, type StorageLike } from "./storage.js";
import type { ClientSurface } from "./design-shell.js";

const COMPOSER_SEED_KEY = "mokun.launchComposerSeed";

export interface LaunchIntent {
  composerSeed?: string;
  /** The tab a mounted shell switches to; a shell mounting fresh reads the persisted launch surface instead. */
  surface?: ClientSurface;
}

export function persistLaunchIntent(
  intent: LaunchIntent,
  storage: StorageLike | null = defaultStorage()
): void {
  if (intent.composerSeed) writeJson(storage, COMPOSER_SEED_KEY, intent.composerSeed);
  else removeKey(storage, COMPOSER_SEED_KEY);
}

export function readLaunchIntent(storage: StorageLike | null = defaultStorage()): LaunchIntent {
  const seed = readJson<unknown>(storage, COMPOSER_SEED_KEY);
  return typeof seed === "string" && seed ? { composerSeed: seed } : {};
}

type IntentListener = (intent: LaunchIntent) => void;
const liveListeners = new Set<IntentListener>();

/** A mounted shell takes intents live; it reads the stored one only at mount. */
export function subscribeLaunchIntents(listener: IntentListener): () => void {
  liveListeners.add(listener);
  return () => liveListeners.delete(listener);
}

/** Hands the intent to the mounted shell; false when none is listening (persist it instead). */
export function deliverLaunchIntent(intent: LaunchIntent): boolean {
  if (liveListeners.size === 0) return false;
  for (const listener of liveListeners) listener(intent);
  return true;
}

export function clearLaunchIntent(storage: StorageLike | null = defaultStorage()): void {
  persistLaunchIntent({}, storage);
}

/** What an onboarding hand-off changes in the shell; `seedNonce` is the composer seed's current nonce. */
export function launchIntentShell(
  intent: LaunchIntent,
  seedNonce: number
): { composerSeed?: { text: string; nonce: number } } {
  return intent.composerSeed
    ? { composerSeed: { text: intent.composerSeed, nonce: seedNonce + 1 } }
    : {};
}
