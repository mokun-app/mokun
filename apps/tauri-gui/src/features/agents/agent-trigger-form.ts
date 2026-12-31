/**
 * The trigger sheet's form: its state, the state of an existing entry, and
 * the entry a complete form describes. The runtime validates and plans
 * (`previewAgentTrigger`): the form never parses a cron expression or decides
 * whether a time is still ahead.
 */

import type { AgentSheetKind } from "../../domain/agent-editor.js";
import {
  AGENT_WEEKDAYS,
  PULL_REQUEST_OCCASIONS,
  type AgentScheduleEvery,
  type AgentTrigger,
  type AgentWeekday,
  type PullRequestOccasion
} from "../../domain/agents.js";
import { defaultScheduleTrigger } from "../../domain/agent-triggers.js";

export type TriggerSheetKind = AgentSheetKind;

export interface SheetForm {
  kind: TriggerSheetKind;
  every: AgentScheduleEvery;
  /** Local "HH:MM" (for `once`, the time on `date`). */
  at: string;
  /** Local "YYYY-MM-DD", only for `once`. */
  date: string;
  /** Five fields, only for `cron`. */
  cron: string;
  hours: number;
  days: AgentWeekday[];
  path: string;
  pattern: string;
  recursive: boolean;
  /** Only for `pull_request`: what starts a run. */
  occasions: PullRequestOccasion[];
  mine: boolean;
}

/** @provenance contract The runtime accepts an hour interval of 1 to 23 (`schedule.ts`). */
export const MAX_HOURS = 23;

const DATE_AT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/;

/** "YYYY-MM-DD" of `now` in local time. */
export function localDateText(now: Date): string {
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function initialForm(
  trigger: AgentTrigger | null,
  kind: TriggerSheetKind,
  now: Date = new Date()
): SheetForm {
  const base: SheetForm = {
    kind,
    every: defaultScheduleTrigger().every,
    at: defaultScheduleTrigger().at,
    date: localDateText(now),
    cron: "",
    hours: 1,
    days: ["mon"],
    path: "",
    pattern: "",
    recursive: false,
    occasions: ["opened"],
    mine: false
  };
  if (trigger?.kind === "schedule" && trigger.every === "once") {
    const match = DATE_AT.exec(trigger.at);
    return {
      ...base,
      kind: "once",
      every: "once",
      date: match?.[1] ?? base.date,
      at: match?.[2] ?? base.at
    };
  }
  if (trigger?.kind === "schedule" && trigger.every === "cron") {
    return { ...base, kind: "cron", every: "cron", cron: trigger.cron ?? "" };
  }
  if (trigger?.kind === "schedule") {
    return {
      ...base,
      kind: "schedule",
      every: trigger.every,
      at: trigger.at,
      hours: trigger.hours ?? 1,
      days: trigger.days ?? base.days
    };
  }
  if (trigger?.kind === "folder") {
    return {
      ...base,
      kind: "folder",
      path: trigger.path,
      pattern: trigger.pattern ?? "",
      recursive: trigger.recursive === true
    };
  }
  if (trigger?.kind === "pull_request") {
    return { ...base, kind: "pull_request", occasions: trigger.on, mine: trigger.mine === true };
  }
  return base;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Kinds whose entry only the runtime can vouch for (it reads the expression or the date). */
export function needsRuntimeCheck(kind: TriggerSheetKind): boolean {
  return kind === "cron" || kind === "once";
}

/** The entry the form describes, or null while it is incomplete. */
export function triggerFromForm(form: SheetForm): AgentTrigger | null {
  if (form.kind === "cron") {
    const cron = form.cron.trim();
    return cron === "" ? null : { kind: "schedule", every: "cron", at: "", cron };
  }
  if (form.kind === "once") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date) || !TIME.test(form.at)) return null;
    return { kind: "schedule", every: "once", at: `${form.date}T${form.at}` };
  }
  if (form.kind === "folder") {
    const path = form.path.trim();
    const pattern = form.pattern.trim();
    if (!path) return null;
    return {
      kind: "folder",
      path,
      ...(pattern ? { pattern } : {}),
      ...(form.recursive ? { recursive: true } : {})
    };
  }
  if (form.kind === "pull_request") {
    const on = PULL_REQUEST_OCCASIONS.filter((occasion) => form.occasions.includes(occasion));
    return on.length === 0
      ? null
      : { kind: "pull_request", on, ...(form.mine ? { mine: true } : {}) };
  }
  if (!TIME.test(form.at)) return null;
  if (form.every === "hour") {
    return Number.isInteger(form.hours) && form.hours >= 1 && form.hours <= MAX_HOURS
      ? { kind: "schedule", every: "hour", at: "00:00", hours: form.hours }
      : null;
  }
  if (form.every === "week") {
    const days = AGENT_WEEKDAYS.filter((day) => form.days.includes(day));
    return days.length > 0 ? { kind: "schedule", every: "week", at: form.at, days } : null;
  }
  return { kind: "schedule", every: form.every, at: form.at };
}
