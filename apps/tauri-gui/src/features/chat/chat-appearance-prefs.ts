/**
 * Live chat appearance prefs shared by Appearance settings and the transcript.
 * Font size / tool density already lived in localStorage; reveal mode joins the
 * same plane so ChatView picks up changes without a remount. The desk pet
 * toggle mirrors runtime `companionPetEnabled` the same way (so does the
 * online place lookup, `mapLookupOnline`, default on), and the OS
 * notification level runtime `notificationLevel` (read by the attention hook
 * when an event fires).
 *
 * `getChatAppearancePrefs` returns a stable object reference until a patch —
 * required for `useSyncExternalStore` (new objects every read loop forever).
 */

import {
  DEFAULT_NOTIFICATION_LEVEL,
  readNotificationLevel,
  type NotificationLevel
} from "../../domain/attention-notifications.js";
import { typeScale } from "../../ui/theme/tokens.js";

export type StreamRevealMode = "smooth" | "instant";
export type ToolDensity = "compact" | "standard" | "detailed";

export interface ChatAppearancePrefs {
  chatFontSize: number;
  chatStreamRevealMode: StreamRevealMode;
  chatToolDensity: ToolDensity;
  companionPetEnabled: boolean;
  /** Runtime `mapLookupOnline`: place names may be sent to a geocoder and map tiles are fetched. */
  mapLookupOnline: boolean;
  notificationLevel: NotificationLevel;
}

const FONT_KEY = "mokun.chatFontSize";
const REVEAL_KEY = "mokun.chatStreamRevealMode";
const DENSITY_KEY = "mokun.chatToolDensity";
const PET_KEY = "mokun.companionPetEnabled";
const MAP_KEY = "mokun.mapLookupOnline";
const NOTIFY_KEY = "mokun.notificationLevel";

/**
 * Chat text size before the user steps it.
 * @provenance design
 */
export const DEFAULT_CHAT_FONT_SIZE = typeScale.chatDefault;

const DEFAULTS: ChatAppearancePrefs = {
  chatFontSize: DEFAULT_CHAT_FONT_SIZE,
  chatStreamRevealMode: "smooth",
  chatToolDensity: "standard",
  companionPetEnabled: false,
  mapLookupOnline: true,
  notificationLevel: DEFAULT_NOTIFICATION_LEVEL
};

type Listener = () => void;
const listeners = new Set<Listener>();

let cached: ChatAppearancePrefs = { ...DEFAULTS };
let storageSynced = false;

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function clampFontSize(value: number): number {
  return Math.min(22, Math.max(11, Math.round(value)));
}

function readReveal(raw: string | null): StreamRevealMode {
  return raw === "instant" ? "instant" : "smooth";
}

function readDensity(raw: string | null): ToolDensity {
  return raw === "compact" || raw === "detailed" ? raw : "standard";
}

function readFromStorage(): ChatAppearancePrefs {
  const storage = browserStorage();
  if (!storage) return { ...DEFAULTS };
  // A missing key is "unset", not 0 — Number(null) would clamp fresh installs to 11 pt.
  const rawFont = storage.getItem(FONT_KEY);
  const parsed = rawFont === null || rawFont.trim() === "" ? Number.NaN : Number(rawFont);
  return {
    chatFontSize: Number.isFinite(parsed) ? clampFontSize(parsed) : DEFAULTS.chatFontSize,
    chatStreamRevealMode: readReveal(storage.getItem(REVEAL_KEY)),
    chatToolDensity: readDensity(storage.getItem(DENSITY_KEY)),
    companionPetEnabled: storage.getItem(PET_KEY) === "true",
    mapLookupOnline: storage.getItem(MAP_KEY) !== "false",
    notificationLevel: readNotificationLevel(storage.getItem(NOTIFY_KEY))
  };
}

function ensureStorageSynced(): void {
  if (storageSynced) return;
  storageSynced = true;
  cached = readFromStorage();
}

export function getChatAppearancePrefs(): ChatAppearancePrefs {
  ensureStorageSynced();
  return cached;
}

export function patchChatAppearancePrefs(patch: Partial<ChatAppearancePrefs>): ChatAppearancePrefs {
  ensureStorageSynced();
  const next: ChatAppearancePrefs = {
    ...cached,
    ...patch,
    chatFontSize: clampFontSize(patch.chatFontSize ?? cached.chatFontSize)
  };
  const storage = browserStorage();
  if (storage) {
    storage.setItem(FONT_KEY, String(next.chatFontSize));
    storage.setItem(REVEAL_KEY, next.chatStreamRevealMode);
    storage.setItem(DENSITY_KEY, next.chatToolDensity);
    storage.setItem(PET_KEY, String(next.companionPetEnabled));
    storage.setItem(MAP_KEY, String(next.mapLookupOnline));
    storage.setItem(NOTIFY_KEY, next.notificationLevel);
  }
  cached = next;
  for (const listener of listeners) listener();
  return cached;
}

/** Swift `ChatTextSize`: one point per step, clamped; `reset` is the default size. */
export function stepChatFontSize(step: "in" | "out" | "reset"): ChatAppearancePrefs {
  const size = getChatAppearancePrefs().chatFontSize;
  const next = step === "in" ? size + 1 : step === "out" ? size - 1 : DEFAULT_CHAT_FONT_SIZE;
  return patchChatAppearancePrefs({ chatFontSize: next });
}

/** Seed local mirror from runtime settings without dropping unknown keys. */
export function hydrateChatAppearancePrefs(settings: Record<string, unknown>): void {
  const patch: Partial<ChatAppearancePrefs> = {};
  if (settings.chatStreamRevealMode === "instant" || settings.chatStreamRevealMode === "smooth") {
    patch.chatStreamRevealMode = settings.chatStreamRevealMode;
  }
  if (typeof settings.companionPetEnabled === "boolean") {
    patch.companionPetEnabled = settings.companionPetEnabled;
  }
  if (typeof settings.mapLookupOnline === "boolean") {
    patch.mapLookupOnline = settings.mapLookupOnline;
  }
  if (typeof settings.notificationLevel === "string") {
    patch.notificationLevel = readNotificationLevel(settings.notificationLevel);
  }
  if (Object.keys(patch).length > 0) patchChatAppearancePrefs(patch);
}

export function subscribeChatAppearancePrefs(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test helper — reset in-memory cache between cases. */
export function resetChatAppearancePrefsForTests(): void {
  cached = { ...DEFAULTS };
  storageSynced = false;
}
