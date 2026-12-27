/**
 * What a tray / menu bar shows of the agents: the runs waiting on the user and
 * every agent with when it runs next, in the client's language. Derived from
 * the status itself (`AgentsStatusWire`), so the Mac, the Tauri shell and the
 * phone read one answer instead of each building its own summary.
 */

import type { AgentsStatusWire, AgentsTrayWire } from "./agents-wire.js";
import { resolveDisplayLocale } from "../../utils/display-locale.js";
import { withAgentsStatusText } from "./agent-wire-text.js";
import { toolKindLabel } from "./grant-summary.js";
import { hostTimeZone } from "./host-time-zone.js";
import { DAY_MS, offsetAt } from "../sub-agent/schedule-clock.js";

/**
 * Days ahead a next run is written as a weekday and time; further out it gets a date.
 * @provenance design
 */
const WEEKDAY_WINDOW_DAYS = 6;
/** "08:00", "Mon 08:00" or "11/12/26, 08:00" in the locale's own format. */
export function nextRunText(
  iso: string,
  locale: unknown,
  now: Date = new Date(),
  timeZone?: string
): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const tag = resolveDisplayLocale(locale);
  const dayNumber = (d: Date) =>
    Math.floor((d.getTime() + offsetAt(d.getTime(), timeZone)) / DAY_MS);
  const days = dayNumber(at) - dayNumber(now);
  const options: Intl.DateTimeFormatOptions =
    days <= 0
      ? { hour: "numeric", minute: "2-digit" }
      : days <= WEEKDAY_WINDOW_DAYS
        ? { weekday: "short", hour: "numeric", minute: "2-digit" }
        : { dateStyle: "short", timeStyle: "short" };
  return new Intl.DateTimeFormat(tag, { ...options, ...(timeZone ? { timeZone } : {}) }).format(at);
}

export function agentsTray(
  status: Pick<AgentsStatusWire, "waiting" | "agents" | "paused">,
  locale: unknown,
  now: Date = new Date(),
  timeZone: string | undefined = hostTimeZone()
): AgentsTrayWire {
  return {
    waiting: status.waiting.map((run) => ({
      sessionId: run.sessionId,
      projectId: run.projectId,
      title: run.title,
      label: run.toolName ? toolKindLabel(run.toolName, locale) : ""
    })),
    agents: status.agents.map((agent) => {
      const text = agent.nextRunAt ? nextRunText(agent.nextRunAt, locale, now, timeZone) : "";
      return {
        name: agent.name,
        title: agent.title,
        projectId: agent.projectId,
        paused: agent.paused,
        needsTrust: agent.trust !== undefined && agent.trust !== "trusted",
        ...(text ? { nextRunText: text } : {})
      };
    }),
    pausedAll: status.paused
  };
}

const trayCache = new WeakMap<object, Map<string, AgentsStatusWire>>();

/** The status with its tray and sentences in `locale`; the same object for the same status and language (the patch differ sees no change). */
export function withAgentsTray(status: AgentsStatusWire, locale: string): AgentsStatusWire {
  let byLocale = trayCache.get(status);
  if (!byLocale) trayCache.set(status, (byLocale = new Map<string, AgentsStatusWire>()));
  // The zone is part of the text: a client that travelled gets the new hours.
  const zone = hostTimeZone();
  const key = `${locale}\n${zone ?? ""}`;
  let out = byLocale.get(key);
  if (!out)
    byLocale.set(
      key,
      (out = {
        ...withAgentsStatusText(status, locale),
        tray: agentsTray(status, locale, new Date(), zone)
      })
    );
  return out;
}
