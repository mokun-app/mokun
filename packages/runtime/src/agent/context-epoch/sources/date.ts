import { defineContextSource } from "../source.js";
import type { AmbientInputStore } from "../ambient-inputs.js";

export const MOKUN_DATE_KEY = "mokun/date";

export interface DateSourceValue {
  calendarDate: string;
  timeZone: string;
  display: string;
}

/** Day-granularity calendar identity in the local (or resolved) time zone. */
export function calendarDateInTimeZone(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}

/**
 * The model-facing date: the day in English plus the zone as a UTC offset.
 * Never the zone's name — "Europe/Berlin" is a region, and a region pulled a
 * local model into German pages and replies for English briefs. The reply
 * language follows the user's message, not the host.
 */
export function formatDateDisplay(now: Date, timeZone: string): string {
  const formatted = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone
  }).format(now);
  return `${formatted} (${utcOffsetLabel(now, timeZone)}).`;
}

/** `UTC+02:00`, `UTC-05:00`, or `UTC` — the offset of `timeZone` at `now`. */
export function utcOffsetLabel(now: Date, timeZone: string): string {
  const zoneName = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(now)
    .find((part) => part.type === "timeZoneName")?.value;
  // ICU writes UTC itself as "GMT" or "GMT+00:00" depending on its version.
  const offset = (zoneName ?? "GMT").replace(/^GMT/, "").replace(/^[+-]00:00$/, "");
  return `UTC${offset}`;
}

export function loadDateSourceValue(now: Date = new Date()): DateSourceValue {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "local time";
  return {
    calendarDate: calendarDateInTimeZone(now, timeZone),
    timeZone,
    display: formatDateDisplay(now, timeZone)
  };
}

function renderDateLine(value: DateSourceValue): string {
  return `[CURRENT DATE] ${value.display} Use this when interpreting “today”, “latest”, “recent”, “now”, and other relative time references.`;
}

export function createDateContextSource(store: AmbientInputStore) {
  return defineContextSource<DateSourceValue>({
    key: MOKUN_DATE_KEY,
    // Next to the chat's own folder: a head that names the day is another one tomorrow.
    placement: "chat",
    serialize: (value) => ({
      calendarDate: value.calendarDate,
      timeZone: value.timeZone,
      display: value.display
    }),
    deserialize: (json) => json as DateSourceValue,
    // `display` is derived: a stored snapshot rendered in an older format is
    // still the same day and must not earn an "updated" notice.
    equal: (a, b) => a.calendarDate === b.calendarDate && a.timeZone === b.timeZone,
    load: () => {
      const now = store.get().now?.() ?? new Date();
      return loadDateSourceValue(now);
    },
    renderBaseline: renderDateLine,
    renderUpdate: (_previous, current) => renderDateLine(current)
  });
}
