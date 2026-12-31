/**
 * An agent trigger in one line, in the client's language ("Weekdays at 07:00",
 * "New *.pdf in Downloads"), and the next runs of a schedule — so a client
 * renders and validates a trigger without a cron parser of its own. The words
 * are the display catalog's (`display-catalog/agent-triggers-<locale>.ts`); the
 * shape of a cron expression is read from the parsed fields, never from its
 * text, and an expression no phrase fits reads as a custom schedule.
 */

import path from "node:path";

import { AGENT_TRIGGER_TEXT_DE } from "../../display-catalog/agent-triggers-de.js";
import { AGENT_TRIGGER_TEXT_EN } from "../../display-catalog/agent-triggers-en.js";
import { AGENT_TRIGGER_TEXT_ES } from "../../display-catalog/agent-triggers-es.js";
import { AGENT_TRIGGER_TEXT_FR } from "../../display-catalog/agent-triggers-fr.js";
import { AGENT_TRIGGER_TEXT_JA } from "../../display-catalog/agent-triggers-ja.js";
import { AGENT_TRIGGER_TEXT_ZH_HANS } from "../../display-catalog/agent-triggers-zh-hans.js";
import type { AgentTriggerWords } from "../../display-catalog/agent-trigger-text-types.js";
import { resolveDisplayLocale, type DisplayLocale } from "../../utils/display-locale.js";
import { parseTriggers, type AgentTrigger } from "../sub-agent/agent-definition-fields.js";
import { parseCron, type CronExpr } from "../sub-agent/cron.js";
import { nextOccurrence, type ScheduleDay, type ScheduleTrigger } from "../sub-agent/schedule.js";
import { trimTrailing } from "../../utils/char-trim.js";

const TEXT: { readonly [L in DisplayLocale]: AgentTriggerWords } = {
  en: AGENT_TRIGGER_TEXT_EN,
  de: AGENT_TRIGGER_TEXT_DE,
  es: AGENT_TRIGGER_TEXT_ES,
  fr: AGENT_TRIGGER_TEXT_FR,
  ja: AGENT_TRIGGER_TEXT_JA,
  "zh-Hans": AGENT_TRIGGER_TEXT_ZH_HANS
};

/** The calendar and weekday names of a catalog language (ICU). */
const INTL_TAG: { readonly [L in DisplayLocale]: string } = {
  en: "en-GB",
  de: "de-DE",
  es: "es-ES",
  fr: "fr-FR",
  ja: "ja-JP",
  "zh-Hans": "zh-CN"
};

const DAY_ORDER: readonly ScheduleDay[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WORKDAY_NUMBERS = [1, 2, 3, 4, 5];

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match
  );
}

function weekdayName(locale: DisplayLocale, index: number): string {
  // The reference date is a Sunday, so index 0 is Sunday.
  return new Intl.DateTimeFormat(INTL_TAG[locale], { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2024, 0, 7 + index))
  );
}

function listNames(words: AgentTriggerWords, names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(words.separator)}${words.lastSeparator}${names.at(-1)}`;
}

/** English reads a day of the month as an ordinal; the other languages carry theirs in the template. */
function dayOfMonth(locale: DisplayLocale, day: number): string {
  if (locale !== "en") return String(day);
  const rule = new Intl.PluralRules("en", { type: "ordinal" }).select(day);
  const suffix = ({ one: "st", two: "nd", few: "rd", other: "th" } as Record<string, string>)[rule];
  return `${day}${suffix ?? "th"}`;
}

function clock(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function evenStep(values: readonly number[], size: number): number | undefined {
  if (values.length < 2 || values[0] !== 0) return undefined;
  const step = values[1]!;
  const regular = values.every((value, index) => value === index * step);
  return regular && size % step === 0 && values.length === size / step ? step : undefined;
}

function cronPhrase(expr: CronExpr, source: string, locale: DisplayLocale): string {
  const words = TEXT[locale];
  const custom = fill(words.custom, { expr: source });
  if (expr.months.size !== 12) return custom;
  // "Free" is what the sets say (every day), not Vixie's starred flag (`*/2` is starred but restricts).
  const freeDayOfMonth = expr.daysOfMonth.size === 31;
  const freeDayOfWeek = expr.daysOfWeek.size === 7;
  const days = freeDayOfWeek
    ? undefined
    : [...new Set([...expr.daysOfWeek].map((day) => day % 7))].sort((a, b) => a - b);
  const [minute, hour] = [expr.minutes[0], expr.hours[0]];
  const fixedTime = expr.minutes.length === 1 && expr.hours.length === 1;
  if (fixedTime && freeDayOfMonth) {
    const time = clock(hour!, minute!);
    if (!days) return fill(words.daily, { time });
    if (days.length === WORKDAY_NUMBERS.length && days.every((d, i) => d === WORKDAY_NUMBERS[i])) {
      return fill(words.weekdays, { time });
    }
    const names = days.map((day) => weekdayName(locale, day));
    return fill(words.weekly, { days: listNames(words, names), time });
  }
  if (fixedTime && freeDayOfWeek && expr.daysOfMonth.size === 1) {
    const [day] = [...expr.daysOfMonth];
    const template = day! > 28 ? words.monthlyWhereExists : words.monthly;
    return fill(template, { day: dayOfMonth(locale, day!), time: clock(hour!, minute!) });
  }
  if (!freeDayOfMonth || !freeDayOfWeek) return custom;
  const everyMinutes = expr.hours.length === 24 ? evenStep(expr.minutes, 60) : undefined;
  if (everyMinutes) return fill(words.everyMinutes, { n: everyMinutes });
  if (expr.minutes.length === 1 && minute === 0) {
    if (expr.hours.length === 24) return words.everyHour;
    const everyHours = evenStep(expr.hours, 24);
    if (everyHours) return fill(words.everyHours, { n: everyHours });
  }
  return custom;
}

function scheduleSummary(trigger: ScheduleTrigger, locale: DisplayLocale, now: Date): string {
  const words = TEXT[locale];
  const time = trigger.at ?? "00:00";
  switch (trigger.every) {
    case "hour": {
      const n = trigger.hours ?? 1;
      if (n === 1) return words.everyHour;
      // Each day restarts the series at `at`: only a divisor of 24 keeps the spacing across midnight.
      return 24 % n === 0
        ? fill(words.everyHours, { n })
        : fill(words.everyHoursRestart, { n, time });
    }
    case "day":
      return fill(words.daily, { time });
    case "weekday":
      return fill(words.weekdays, { time });
    case "week": {
      const names = (trigger.days ?? []).map((day) => weekdayName(locale, DAY_ORDER.indexOf(day)));
      return fill(words.weekly, { days: listNames(words, names), time });
    }
    case "once": {
      const [date = "", at = ""] = (trigger.at ?? "").split("T");
      const when = new Date(`${date}T12:00:00Z`);
      const sameYear = when.getUTCFullYear() === now.getFullYear();
      const shown = new Intl.DateTimeFormat(INTL_TAG[locale], {
        day: "numeric",
        month: "short",
        ...(sameYear ? {} : { year: "numeric" }),
        timeZone: "UTC"
      }).format(when);
      return fill(words.once, { date: shown, time: at });
    }
    case "cron": {
      const source = trigger.cron ?? "";
      const parsed = parseCron(source);
      return parsed.ok
        ? cronPhrase(parsed.expr, source, locale)
        : fill(words.custom, { expr: source });
    }
  }
}

/** One line for a trigger in the client's language (the catalog's base language for an unknown one). */
export function describeTrigger(
  trigger: AgentTrigger,
  locale?: unknown,
  now: Date = new Date()
): string {
  const resolved = resolveDisplayLocale(locale);
  if (trigger.kind === "schedule") return scheduleSummary(trigger, resolved, now);
  const words = TEXT[resolved];
  if (trigger.kind === "pull_request") {
    const { name, opened, checkFailed, commented, mine } = words.pullRequest;
    const phrases = { opened, check_failed: checkFailed, commented };
    const list = trigger.on.map((occasion) => phrases[occasion]).join(words.separator);
    return `${name}${list}${trigger.mine ? mine : ""}`;
  }
  const folder = path.basename(trimTrailing(trigger.path, "\\/")) || trigger.path;
  const base = trigger.pattern
    ? fill(words.folderPattern, { pattern: trigger.pattern, folder })
    : fill(words.folderAny, { folder });
  return trigger.recursive ? `${base}${words.recursive}` : base;
}

export type AgentTriggerWire = AgentTrigger & { summary: string };

export function withTriggerSummary(trigger: AgentTrigger, locale?: unknown): AgentTriggerWire {
  return { ...trigger, summary: describeTrigger(trigger, locale) };
}

/**
 * Longest list of next runs a preview carries.
 * @provenance cap
 */
export const PREVIEW_MAX_RUNS = 10;
/**
 * Next runs a preview lists when the client names no count.
 * @provenance design
 */
const PREVIEW_DEFAULT_RUNS = 5;

export interface TriggerPreview {
  valid: boolean;
  /** A message from the parser, or `in_past`: a `once` slot that has already gone by. */
  error?: string;
  summary: string;
  /** ISO times of the next runs (a schedule only). */
  next: string[];
}

/** Validate a trigger as a definition file would read it, word it, and list its next runs. */
export function previewTrigger(
  raw: unknown,
  options: { count?: number; locale?: unknown; now?: Date; timeZone?: string } = {}
): TriggerPreview {
  const problems: string[] = [];
  const [trigger] = parseTriggers([raw], (message) => problems.push(message));
  if (!trigger)
    return { valid: false, error: problems[0] ?? "not a trigger", summary: "", next: [] };
  const now = options.now ?? new Date();
  const count = Math.min(
    Math.max(Math.floor(options.count ?? PREVIEW_DEFAULT_RUNS), 1),
    PREVIEW_MAX_RUNS
  );
  const next: string[] = [];
  const summary = describeTrigger(trigger, options.locale, now);
  if (
    trigger.kind === "schedule" &&
    trigger.every === "once" &&
    !nextOccurrence(trigger, now, options.timeZone)
  ) {
    return { valid: false, error: "in_past", summary, next };
  }
  if (trigger.kind === "schedule") {
    for (let after = now; next.length < count;) {
      const occurrence = nextOccurrence(trigger, after, options.timeZone);
      if (!occurrence) break;
      next.push(occurrence.toISOString());
      after = occurrence;
    }
  }
  return { valid: true, summary, next };
}
