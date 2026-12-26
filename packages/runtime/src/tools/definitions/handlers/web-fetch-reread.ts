/** A plain re-read of a page deep_research already read is answered from its run report. */

import { findResearchRunSection, type ResearchRunSection } from "../../web/web-research-ledger.js";

/**
 * Arguments that shape how a page is read. A call that sets none of them asks
 * for the page as such; strict-schema models send every optional field, so
 * an empty string, an empty list or `false` counts as unset.
 */
const READ_SHAPING_ARGS = [
  "goal",
  "research_goal",
  "fields",
  "selectors",
  "render_javascript",
  "renderJavascript",
  "use_crawl4ai",
  "headers",
  "cookie"
] as const;

export function isPlainReRead(args: Record<string, unknown>): boolean {
  return READ_SHAPING_ARGS.every((key) => {
    const value = args[key];
    if (value === undefined || value === null || value === false) return true;
    if (typeof value === "string") return value.trim() === "";
    if (Array.isArray(value)) return value.length === 0;
    return typeof value === "object" && Object.keys(value).length === 0;
  });
}

/** Pages a deep_research run in this workspace already read, by requested URL. */
export async function researchRunSections(
  workspaceRoot: string,
  urls: readonly string[],
  notesPath: string | undefined
): Promise<Map<string, ResearchRunSection>> {
  const found = new Map<string, ResearchRunSection>();
  for (const url of urls) {
    const kept = await findResearchRunSection(workspaceRoot, url, notesPath);
    if (kept) found.set(url, kept);
  }
  return found;
}

export function renderRunSection(kept: ResearchRunSection): string {
  return `[already read by deep_research: source ${kept.label} in ${kept.report} — not fetched again; a \`goal\` reads the live page for other passages]\n${kept.section}`;
}
