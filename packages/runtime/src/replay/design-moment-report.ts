/**
 * p50 / p90 per design moment and serving class, from the `design_moment` rows
 * of the trace folder (`<config>/traces/<sessionId>/*.jsonl`). Part of the
 * trace query family beside `submit-telemetry-queries.ts`; run it with
 * `mokun hardening design-moments`. Percentiles cover the moments that
 * reached their result (`ok`); fallbacks and failures are counted beside them.
 */

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { DESIGN_MOMENTS, type DesignMoment } from "../design/design-moments.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ReplayDesignMomentEventV1 } from "../agent/trace/types.js";

export type DesignMomentClass = NonNullable<ReplayDesignMomentEventV1["servingClass"]> | "unknown";

export interface DesignMomentRow {
  moment: DesignMoment;
  variant: string;
  servingClass: DesignMomentClass;
  count: number;
  ok: number;
  fallback: number;
  failed: number;
  /** Over the `ok` rows; null without one. */
  p50Ms: number | null;
  p90Ms: number | null;
}

/** Nearest-rank percentile of an ascending-sorted array. */
function percentile(sorted: readonly number[], fraction: number): number | null {
  if (sorted.length === 0) return null;
  const rank = Math.ceil(fraction * sorted.length);
  return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1] ?? null;
}

/** A parsed trace line as a design moment row, or null for any other line. */
export function asDesignMomentEvent(parsed: unknown): ReplayDesignMomentEventV1 | null {
  if (!parsed || typeof parsed !== "object") return null;
  const event = parsed as Partial<ReplayDesignMomentEventV1>;
  if (event.type !== "design_moment") return null;
  if (!DESIGN_MOMENTS.some((moment) => moment === event.moment)) return null;
  if (typeof event.durationMs !== "number" || !Number.isFinite(event.durationMs)) return null;
  return event as ReplayDesignMomentEventV1;
}

/** Rows by moment (vocabulary order), variant and serving class. */
export function summarizeDesignMoments(
  events: readonly ReplayDesignMomentEventV1[]
): DesignMomentRow[] {
  const groups = new Map<string, ReplayDesignMomentEventV1[]>();
  for (const event of events) {
    const key = [event.moment, event.variant ?? "", event.servingClass ?? "unknown"].join("\u0000");
    groups.set(key, [...(groups.get(key) ?? []), event]);
  }
  const rows = [...groups.values()].map((group): DesignMomentRow => {
    const first = group[0]!;
    const okDurations = group
      .filter((event) => event.outcome === "ok")
      .map((event) => event.durationMs)
      .sort((a, b) => a - b);
    return {
      moment: first.moment,
      variant: first.variant ?? "",
      servingClass: first.servingClass ?? "unknown",
      count: group.length,
      ok: okDurations.length,
      fallback: group.filter((event) => event.outcome === "fallback").length,
      failed: group.filter((event) => event.outcome === "failed").length,
      p50Ms: percentile(okDurations, 0.5),
      p90Ms: percentile(okDurations, 0.9)
    };
  });
  const order = (row: DesignMomentRow): number => DESIGN_MOMENTS.indexOf(row.moment);
  return rows.sort(
    (a, b) =>
      order(a) - order(b) ||
      a.variant.localeCompare(b.variant) ||
      a.servingClass.localeCompare(b.servingClass)
  );
}

/** The report as a fixed-width table, one line per row. */
export function formatDesignMomentReport(rows: readonly DesignMomentRow[]): string {
  if (rows.length === 0) return "no design moments recorded";
  const cell = (value: number | null): string => (value === null ? "-" : `${value} ms`);
  const header = ["moment", "variant", "class", "n", "ok", "fallback", "failed", "p50", "p90"];
  const lines = rows.map((row) => [
    row.moment,
    row.variant || "-",
    row.servingClass,
    String(row.count),
    String(row.ok),
    String(row.fallback),
    String(row.failed),
    cell(row.p50Ms),
    cell(row.p90Ms)
  ]);
  const widths = header.map((title, column) =>
    Math.max(title.length, ...lines.map((line) => line[column]!.length))
  );
  const render = (line: readonly string[]): string =>
    line
      .map((value, column) => value.padEnd(widths[column]!))
      .join("  ")
      .trimEnd();
  return [render(header), ...lines.map(render)].join("\n");
}

async function jsonlFilesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch((error: unknown) => {
    noteSuppressedError("design-moment-report.readdir", error, "probe");
    return [];
  });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return jsonlFilesUnder(full);
      return entry.name.endsWith(".jsonl") ? [full] : [];
    })
  );
  return nested.flat();
}

/**
 * Every design moment row of the `.jsonl` files under `dir`; a line that is not
 * JSON (a partial tail) is skipped. `sinceMs` keeps rows recorded at or after it.
 */
export async function readDesignMomentEvents(
  dir: string,
  options: { sinceMs?: number } = {}
): Promise<ReplayDesignMomentEventV1[]> {
  const events: ReplayDesignMomentEventV1[] = [];
  for (const file of await jsonlFilesUnder(dir)) {
    const text = await readFile(file, "utf8");
    for (const line of text.split("\n")) {
      if (!line.includes('"design_moment"')) continue;
      try {
        const event = asDesignMomentEvent(JSON.parse(line));
        if (!event) continue;
        if (options.sinceMs !== undefined && Date.parse(event.recordedAt) < options.sinceMs) {
          continue;
        }
        events.push(event);
      } catch (error) {
        noteSuppressedError("design-moment-report.parse", error, "probe");
      }
    }
  }
  return events;
}
