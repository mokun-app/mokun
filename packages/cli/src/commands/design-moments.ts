/**
 * `mokun hardening design-moments` — p50 / p90 per design moment (U1–U5) and
 * serving class from the trace folder. Reads local files only.
 */
import os from "node:os";
import path from "node:path";
import { getGlobalConfigDirFromEnv } from "@mokun/core";
import {
  formatDesignMomentReport,
  readDesignMomentEvents,
  summarizeDesignMoments
} from "@mokun/runtime";

export const DESIGN_MOMENTS_USAGE =
  "Usage: mokun hardening design-moments [--traces <dir>] [--since-hours <n>] [--json]";

export interface DesignMomentsArgs {
  tracesDir: string | undefined;
  sinceHours: number | undefined;
  json: boolean;
}

/** `[--traces <dir>] [--since-hours <n>] [--json]`; `null` on an unusable flag. */
export function parseDesignMomentsArgs(args: string[]): DesignMomentsArgs | null {
  const parsed: DesignMomentsArgs = { tracesDir: undefined, sinceHours: undefined, json: false };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--json") parsed.json = true;
    else if (arg === "--traces") {
      const value = args[++i];
      if (!value) return null;
      parsed.tracesDir = path.resolve(value);
    } else if (arg === "--since-hours") {
      const value = Number(args[++i]);
      if (!Number.isFinite(value) || value <= 0) return null;
      parsed.sinceHours = value;
    } else return null;
  }
  return parsed;
}

export async function runDesignMomentsCommand(args: string[]): Promise<number> {
  const parsed = parseDesignMomentsArgs(args);
  if (!parsed) {
    console.error(DESIGN_MOMENTS_USAGE);
    return 2;
  }
  const tracesDir =
    parsed.tracesDir ?? path.join(getGlobalConfigDirFromEnv({ homeDir: os.homedir() }), "traces");
  const events = await readDesignMomentEvents(tracesDir, {
    ...(parsed.sinceHours !== undefined
      ? { sinceMs: Date.now() - parsed.sinceHours * 3_600_000 }
      : {})
  });
  const rows = summarizeDesignMoments(events);
  console.log(parsed.json ? JSON.stringify(rows, null, 2) : formatDesignMomentReport(rows));
  return 0;
}
