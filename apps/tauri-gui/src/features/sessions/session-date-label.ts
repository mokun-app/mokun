/**
 * Sidebar session-row date labels. Mirrors `sidebarSessionDateLabel` in
 * `SessionListSupport.swift`: "Today" / "Yesterday", otherwise the short
 * calendar date (`DateFormatter.dateStyle = .short`, no relative formatting).
 * Unit tests pin the boundaries at local midnight.
 */

import { uiText } from "../../i18n/ui-text.js";
import { formatLocale } from "../../domain/ui-locale.js";

const sameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

// Swift `DateFormatter.dateStyle = .short` renders numeric dates
// ("9/2/26" en-US, "02.09.26" de-DE) — a 2-digit field set, never names.
const shortDate = new Intl.DateTimeFormat(formatLocale, {
  year: "2-digit",
  month: "2-digit",
  day: "2-digit"
});

export function sessionDateLabel(updatedAtMs: number, now: Date = new Date()): string {
  const date = new Date(updatedAtMs);
  if (Number.isNaN(date.getTime()) || updatedAtMs <= 0) return "—";
  if (sameLocalDay(date, now)) return uiText("sessions.date.today");
  if (sameLocalDay(date, new Date(now.getTime() - 86_400_000)))
    return uiText("sessions.date.yesterday");
  return shortDate.format(date);
}

const clock = new Intl.DateTimeFormat(formatLocale, { hour: "numeric", minute: "2-digit" });

/**
 * A date of a row listed under a heading: the clock time when the heading already says the day
 * (Today, Yesterday), otherwise the sidebar's label.
 */
export function groupedRowDate(
  updatedAtMs: number,
  groupId: string,
  now: Date = new Date()
): string {
  const date = new Date(updatedAtMs);
  if ((groupId === "today" || groupId === "yesterday") && !Number.isNaN(date.getTime())) {
    return clock.format(date);
  }
  return sessionDateLabel(updatedAtMs, now);
}

const fullDate = new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium", timeStyle: "short" });

/** A chat row's one tooltip: its title, then the full date and time of its last activity. */
export function sessionRowTooltip(title: string, updatedAtMs: number): string {
  const date = new Date(updatedAtMs);
  if (Number.isNaN(date.getTime()) || updatedAtMs <= 0) return title;
  return `${title}\n${fullDate.format(date)}`;
}
