/**
 * What starts an automation on its own, as the agent routes send and take it: the trigger kinds
 * this client edits, and any other kept opaque.
 */

import { isRecord } from "./is-record.js";
import { text } from "./wire-text.js";

export type AgentScheduleEvery = "hour" | "day" | "weekday" | "week" | "once" | "cron";
export type AgentWeekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

/** Monday first: the order a week picker reads. */
export const AGENT_WEEKDAYS: readonly AgentWeekday[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun"
];

export interface AgentScheduleTrigger {
  kind: "schedule";
  every: AgentScheduleEvery;
  /** Local "HH:MM"; a local "YYYY-MM-DDTHH:MM" for `once`; empty for `cron`. */
  at: string;
  /** Five-field expression, only with `every: "cron"`. */
  cron?: string;
  /** Whole hours 1..23, only with `every: "hour"`. */
  hours?: number;
  /** Only with `every: "week"`. */
  days?: AgentWeekday[];
}

export interface AgentFolderTrigger {
  kind: "folder";
  path: string;
  pattern?: string;
  recursive?: boolean;
}

/** What can happen on a pull request, in the order the runtime lists it. */
export const PULL_REQUEST_OCCASIONS = ["opened", "check_failed", "commented"] as const;
export type PullRequestOccasion = (typeof PULL_REQUEST_OCCASIONS)[number];

/** The pull requests of a code project's GitHub repository. */
export interface AgentPullRequestTrigger {
  kind: "pull_request";
  /** At least one. */
  on: PullRequestOccasion[];
  /** Only the user's own. */
  mine?: boolean;
}

/**
 * A trigger entry this client does not know (a newer kind, an `every` value
 * it has no form for, a damaged entry). It is kept as the file has it, shown
 * as unsupported and written back verbatim, never dropped on save.
 */
export interface AgentOpaqueTrigger {
  kind: "opaque";
  raw: unknown;
}

export type AgentTrigger =
  AgentScheduleTrigger | AgentFolderTrigger | AgentPullRequestTrigger | AgentOpaqueTrigger;

const EVERY: ReadonlySet<string> = new Set(["hour", "day", "weekday", "week", "once", "cron"]);
const ONCE_AT = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const AT = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A list of occasions this client knows them all of: another one is kept opaque, never dropped on save. */
export function readOccasions(value: unknown): PullRequestOccasion[] {
  const named: unknown[] = Array.isArray(value) ? value : [value];
  const on = PULL_REQUEST_OCCASIONS.filter((occasion) => named.includes(occasion));
  return on.length === new Set(named).size ? on : [];
}

function readPullRequestTrigger(value: Record<string, unknown>): AgentPullRequestTrigger | null {
  const on = readOccasions(value.on);
  if (on.length === 0) return null;
  return { kind: "pull_request", on, ...(value.mine === true ? { mine: true } : {}) };
}

export function readTrigger(value: unknown): AgentTrigger | null {
  if (!isRecord(value)) return null;
  if (value.kind === "folder") {
    const path = text(value.path);
    if (!path) return null;
    const pattern = text(value.pattern);
    return {
      kind: "folder",
      path,
      ...(pattern ? { pattern } : {}),
      ...(typeof value.recursive === "boolean" ? { recursive: value.recursive } : {})
    };
  }
  if (value.kind === "pull_request") return readPullRequestTrigger(value);
  if (value.kind !== "schedule") return null;
  if (typeof value.every !== "string" || !EVERY.has(value.every)) return null;
  const cron = value.every === "cron" ? text(value.cron) : undefined;
  if (value.every === "cron" && !cron) return null;
  const at = value.every === "cron" ? "" : value.at;
  const clock = value.every === "once" ? ONCE_AT : AT;
  if (typeof at !== "string" || (value.every !== "cron" && !clock.test(at))) return null;
  const days = Array.isArray(value.days)
    ? AGENT_WEEKDAYS.filter((day) => (value.days as unknown[]).includes(day))
    : [];
  return {
    kind: "schedule",
    every: value.every as AgentScheduleEvery,
    at,
    ...(cron ? { cron } : {}),
    ...(typeof value.hours === "number" && Number.isInteger(value.hours)
      ? { hours: value.hours }
      : {}),
    ...(days.length > 0 ? { days } : {})
  };
}

/** A trigger entry of a saved definition: a known one decoded, any other kept as an opaque pass-through. */
export function readWireTrigger(value: unknown): AgentTrigger {
  return readTrigger(value) ?? { kind: "opaque", raw: value };
}
