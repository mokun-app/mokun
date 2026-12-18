/**
 * Display text on the wire, in the client's UI language. The store
 * keeps codes + arguments and its English rendering; this step rewrites only
 * what a client shows, per connection language, at serialization. History,
 * model-facing text and stored sessions never change.
 *
 * Identity matters: the state-patch differ compares messages by reference, so
 * a localized message is cached per language and source object — an unchanged
 * message stays the same object and never re-ships. A localizer returns its
 * message untouched where nothing applies (mostly in the base language).
 */

import { isRecord } from "../../utils/unknown-record.js";
import { localizeHarnessBlocksMessage } from "./display-catalog/harness-blocks.js";
import { localizeNoticeMessage } from "./display-catalog/notices.js";
import { localizeLiveTurnSteps, localizeStepMessage } from "./display-catalog/step-phrases.js";

type WireRecord = Record<string, unknown>;

/** Rewrites one wire message's display fields for `locale`; returns the same object when nothing applies. */
export type WireMessageLocalizer = (message: WireRecord, locale: string) => WireRecord;

/** Rewrites the live turn's display fields for `locale`; returns the same object when nothing applies. */
export type LiveTurnLocalizer = (liveTurn: WireRecord, locale: string) => WireRecord;

export interface WireLocalizers {
  messages: readonly WireMessageLocalizer[];
  liveTurn: readonly LiveTurnLocalizer[];
}

/** The localizers every connection's state goes through — one per display-text owner. */
export const WIRE_LOCALIZERS: WireLocalizers = {
  messages: [localizeNoticeMessage, localizeHarnessBlocksMessage, localizeStepMessage],
  liveTurn: [localizeLiveTurnSteps]
};

const caches = new WeakMap<WireLocalizers, Map<string, WeakMap<object, WireRecord>>>();

function cacheFor(localizers: WireLocalizers, locale: string): WeakMap<object, WireRecord> {
  let byLocale = caches.get(localizers);
  if (!byLocale) {
    byLocale = new Map();
    caches.set(localizers, byLocale);
  }
  let cache = byLocale.get(locale);
  if (!cache) {
    cache = new WeakMap();
    byLocale.set(locale, cache);
  }
  return cache;
}

function localizeRecord(
  value: unknown,
  locale: string,
  steps: readonly ((record: WireRecord, locale: string) => WireRecord)[],
  localizers: WireLocalizers
): unknown {
  if (steps.length === 0 || !isRecord(value)) return value;
  const cache = cacheFor(localizers, locale);
  const cached = cache.get(value);
  if (cached) return cached;
  let next = value;
  for (const step of steps) next = step(next, locale);
  cache.set(value, next);
  return next;
}

/** Wire messages for `locale` — the same array for the base language. */
export function localizeWireMessages(
  messages: readonly unknown[],
  locale: string,
  localizers: WireLocalizers = WIRE_LOCALIZERS
): unknown[] {
  if (localizers.messages.length === 0) return messages as unknown[];
  const localized = messages.map((message) =>
    localizeRecord(message, locale, localizers.messages, localizers)
  );
  return localized.every((message, at) => message === messages[at])
    ? (messages as unknown[])
    : localized;
}

/** The live turn presentation for `locale`. */
export function localizeLiveTurn(
  liveTurn: unknown,
  locale: string,
  localizers: WireLocalizers = WIRE_LOCALIZERS
): unknown {
  return localizeRecord(liveTurn, locale, localizers.liveTurn, localizers);
}
