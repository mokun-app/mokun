/**
 * What a save derives from one live message — its redacted form, stored JSON
 * and activity key — kept per message object, together with where the
 * database holds that JSON. A save, a load and a restore hand the same
 * knowledge on, so an unchanged message is never redacted, serialized, hashed
 * or compared again: the cost of a save follows what changed.
 *
 * The chat store replaces a message object on every change and a stored
 * message is never edited in place; the knowledge here is keyed on the object
 * and holds for as long as that stays true.
 */
import { redactSessionTranscript } from "../utils/redaction.js";
import {
  ACTIVITY_FIELDS,
  activityChanged,
  activityKeys,
  isRecencyActivity
} from "./session-data-shape.js";
import { storedActivityHashes } from "./session-db-record.js";
import type { SessionRow } from "./session-db.js";
import type { SessionMessageLayout } from "./session-db-messages.js";
import type { SessionData } from "./session-store.js";

type TranscriptMessage = SessionData["messages"][number];

/** One generation of a chat's stored transcript: the row as of one `rev`. */
export interface StoredRun {
  db: object;
  sessionId: string;
  generation: string;
}

/** A chat's stored transcript as of a read snapshot. */
export interface StoredTranscript {
  row: SessionRow;
  origin: StoredRun;
  /** Number of stored message rows. */
  count: number;
  /** The stored message JSON in transcript order. */
  jsons(): string[];
  /** One stored message's JSON: a keyed read for the first few, then the whole transcript. */
  jsonAt(seq: number): string | undefined;
  /** The stored rows' index columns from `seq` on, without their JSON. */
  layoutsFrom(seq: number): SessionMessageLayout[];
}

export interface PreparedMessage {
  /** The message in persisted form. */
  redacted: TranscriptMessage;
  /** Serialized `redacted`, once a save needs it. */
  json?: string;
  /** Computed when a save needs it (`transcriptActivity`). */
  activityKey?: string;
  /** This message is what `run` stores at `seq`: byte for byte when `exact`, else in the fields its activity key reads. */
  run?: StoredRun;
  seq?: number;
  exact?: boolean;
}

/** A transcript prepared for a save: one entry per message, in order. */
export interface PreparedTranscript {
  entries: readonly PreparedMessage[];
  messageJsons: string[];
}

/** A live transcript, redacted for disk. */
export interface RedactedTranscript extends PreparedTranscript {
  messages: SessionData["messages"];
}

const preparedMessages = new WeakMap<object, PreparedMessage>();
const restoredFrom = new WeakMap<object, object>();

function jsonOf(entry: PreparedMessage): string {
  entry.json ??= JSON.stringify(entry.redacted);
  return entry.json;
}

function sameFields(a: object, b: object, keys: readonly string[]): boolean {
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return keys.every((key) => left[key] === right[key]);
}

/** The entry for `restored`, a restore-rewritten copy of the persisted message `stored` describes. */
function entryRestoredFrom(stored: PreparedMessage, restored: object): PreparedMessage {
  const base = stored.redacted;
  const keys = Object.keys(base);
  if (keys.length === Object.keys(restored).length && sameFields(base, restored, keys)) {
    return { ...stored };
  }
  // Restore adds no secrets: what differs is serialized, not redacted again.
  const entry: PreparedMessage = { redacted: restored as TranscriptMessage };
  if (!sameFields(base, restored, ACTIVITY_FIELDS)) return entry;
  if (stored.run !== undefined && stored.seq !== undefined) {
    entry.run = stored.run;
    entry.seq = stored.seq;
  }
  if (stored.activityKey !== undefined) entry.activityKey = stored.activityKey;
  return entry;
}

function prepareMessage(message: TranscriptMessage): PreparedMessage {
  const known = preparedMessages.get(message);
  if (known) return known;
  const from = restoredFrom.get(message);
  const base = from ? preparedMessages.get(from) : undefined;
  // Only a message that is its own persisted form passes its entry on.
  const prepared =
    base && base.redacted === from
      ? entryRestoredFrom(base, message)
      : { redacted: redactSessionTranscript(message) };
  preparedMessages.set(message, prepared);
  return prepared;
}

function transcriptOf(entries: readonly PreparedMessage[]): PreparedTranscript {
  return { entries, messageJsons: entries.map(jsonOf) };
}

/** Redact a live transcript for persistence; the messages must not be mutated after a save. */
export function prepareRedactedTranscript(messages: SessionData["messages"]): RedactedTranscript {
  const entries = messages.map(prepareMessage);
  return { ...transcriptOf(entries), messages: entries.map((entry) => entry.redacted) };
}

/** A transcript already in persisted form (read back from storage): serialized, never redacted. */
export function prepareTranscript(messages: SessionData["messages"]): PreparedTranscript {
  return transcriptOf(messages.map((message) => ({ redacted: message })));
}

/** Messages parsed from `jsons`, a stored transcript: their JSON is known, and where it is stored. */
export function adoptStoredMessages(
  messages: SessionData["messages"],
  jsons: readonly string[],
  run: StoredRun
): void {
  messages.forEach((message, seq) => {
    preparedMessages.set(message, { redacted: message, json: jsons[seq]!, run, seq, exact: true });
  });
}

/**
 * `restored` is a copy of the stored message `stored` that a restore rewrote
 * (new id, settled runs). The first save that meets it prepares it from
 * `stored`: a copy that serializes the same costs nothing, one that differs is
 * serialized but not redacted again, and keeps the stored row's activity key
 * while the fields that key reads are untouched.
 */
export function noteRestored(stored: object, restored: object): void {
  restoredFrom.set(restored, stored);
}

function activityKeyOf(entry: PreparedMessage): string {
  entry.activityKey ??= activityKeys([entry.redacted])[0]!;
  return entry.activityKey;
}

function isFromRun(entry: PreparedMessage, origin: StoredRun): boolean {
  const run = entry.run;
  return (
    run !== undefined &&
    run.generation === origin.generation &&
    run.sessionId === origin.sessionId &&
    run.db === origin.db
  );
}

/** True when message `index` is known to be, byte for byte, the stored message at `index`. */
export function transcriptMessageIsStored(
  transcript: PreparedTranscript,
  stored: StoredTranscript,
  index: number
): boolean {
  const entry = transcript.entries[index];
  return (
    entry !== undefined &&
    entry.exact === true &&
    entry.seq === index &&
    isFromRun(entry, stored.origin)
  );
}

/**
 * Which messages carry the key of a distinct stored message — null unless
 * together they account for every stored message.
 */
function messagesKeyedByStored(
  transcript: PreparedTranscript,
  stored: StoredTranscript
): boolean[] | null {
  if (stored.count === 0) return null;
  const taken = new Uint8Array(stored.count);
  let distinct = 0;
  const keyed = transcript.entries.map((entry) => {
    const seq = entry.seq;
    if (
      seq === undefined ||
      seq >= stored.count ||
      taken[seq] ||
      !isFromRun(entry, stored.origin)
    ) {
      return false;
    }
    taken[seq] = 1;
    distinct += 1;
    return true;
  });
  return distinct === stored.count ? keyed : null;
}

/**
 * A transcript's activity keys (any order) and whether a recency message
 * (`isRecencyActivity`) is new to the stored chat.
 */
export interface TranscriptActivity {
  keys: string[];
  changed: boolean;
}

/**
 * The row already carries the keys of its stored messages, so when the
 * transcript still holds all of them only the others are hashed — and any
 * other recency message is new activity by itself.
 */
export function transcriptActivity(
  transcript: PreparedTranscript,
  stored: StoredTranscript | undefined
): TranscriptActivity {
  const keyed = stored && messagesKeyedByStored(transcript, stored);
  if (!stored || !keyed) {
    const keys = transcript.entries.map(activityKeyOf);
    const recencyKeys = transcript.entries.filter(isRecencyEntry).map(activityKeyOf);
    const storedKeys = stored ? storedActivityHashes(stored.row) : [];
    return { keys, changed: activityChanged(storedKeys, recencyKeys) };
  }
  const added = transcript.entries.filter((_, index) => !keyed[index]);
  return {
    keys: [...storedActivityHashes(stored.row), ...added.map(activityKeyOf)],
    changed: added.some(isRecencyEntry)
  };
}

function isRecencyEntry(entry: PreparedMessage): boolean {
  return isRecencyActivity(entry.redacted);
}

/** The transcript was written as chat `run`'s rows: message `i` is stored at `i`. */
export function markTranscriptStored(transcript: PreparedTranscript, run: StoredRun): void {
  transcript.entries.forEach((entry, seq) => {
    entry.run = run;
    entry.seq = seq;
    entry.exact = true;
  });
}
