import { partitionBrowserConsoleMessages } from "../browser-verify-console-policy.js";
import type { BrowserPageError, BrowserSourceLocation, VerifyDiagnosis } from "./types.js";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
/** Collapse repeated warnings into "N× <signature>", most frequent first. */
export function collapseWarnings(warnings: string[]): string[] {
  const normalize = (text: string): string => {
    const normalized = text
      .replace(/0x[0-9a-fA-F]+/g, "0x…")
      .replace(/\b\d{3,}\b/g, "N")
      .trim();
    return truncate(normalized, 120, "");
  };
  const groups = new Map<string, number>();
  for (const w of warnings) {
    if (!w) continue;
    const key = normalize(w);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  return [...groups.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([text, count]) => (count > 1 ? `${count}× ${text}` : text));
}

function locationToPath(location?: BrowserSourceLocation): string | undefined {
  if (!location?.url) return undefined;
  let pathname = location.url;
  try {
    pathname = new URL(location.url).pathname.replace(/^\//, "");
  } catch (error) {
    // keep raw url
    noteSuppressedError("diagnosis.locationToPath", error, "probe");
  }
  return location.lineNumber ? `${pathname}:${location.lineNumber}` : pathname;
}

/**
 * Pick the single root cause (a real uncaught exception / unhandled rejection
 * beats a bare console.error) and demote the warning noise below it.
 * Headless environment noise (pointer lock, fullscreen, autoplay) is never
 * root cause — it is collapsed with warnings so real bugs stay visible.
 */
export function buildVerifyDiagnosis(input: {
  pageErrors: BrowserPageError[];
  consoleErrors: string[];
  consoleWarnings: string[];
}): VerifyDiagnosis {
  const envPartition = partitionBrowserConsoleMessages([
    ...input.pageErrors.map((e) => e.message),
    ...input.consoleErrors
  ]);
  const environmentNotes = envPartition.environment.map((msg) => `env: ${msg}`);
  const collapsed = collapseWarnings([...input.consoleWarnings, ...environmentNotes]);

  const primary = input.pageErrors.find(
    (e) => partitionBrowserConsoleMessages([e.message]).fatal.length > 0
  );
  if (primary) {
    const source = locationToPath(primary.location);
    return {
      root_cause: { message: primary.message, ...(source ? { source } : {}) },
      collapsed_warnings: collapsed,
      advice: source
        ? `Root cause: "${primary.message}" at ${source}. Fix that FIRST — the ${collapsed.length} warning(s) below are usually downstream of it, not separate bugs.`
        : `Root cause: "${primary.message}". Fix that FIRST — the warnings below are usually downstream of it.`
    };
  }
  const firstError = envPartition.fatal.find((e) => Boolean(e));
  if (firstError) {
    return {
      root_cause: { message: firstError },
      collapsed_warnings: collapsed,
      advice: `First error: "${firstError}". Address it before the ${collapsed.length} warning group(s).`
    };
  }
  return { collapsed_warnings: collapsed };
}
