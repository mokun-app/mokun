/** A project home row's date (Swift `ProjectHomeChatList.dateText`): the time today, the weekday within the last week, else the short date. */

import { formatLocale } from "../../domain/ui-locale.js";

const clock = new Intl.DateTimeFormat(formatLocale, { hour: "numeric", minute: "2-digit" });
const weekday = new Intl.DateTimeFormat(formatLocale, { weekday: "short" });
const shortDate = new Intl.DateTimeFormat(formatLocale, { month: "short", day: "numeric" });

const startOfDay = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

export function homeRowDate(updatedAtMs: number, now: Date = new Date()): string {
  const date = new Date(updatedAtMs);
  if (Number.isNaN(date.getTime()) || updatedAtMs <= 0) return "";
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return clock.format(date);
  if (days > 0 && days < 7) return weekday.format(date);
  return shortDate.format(date);
}
