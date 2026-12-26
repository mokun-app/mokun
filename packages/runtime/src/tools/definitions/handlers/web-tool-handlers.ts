export type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
export { MAX_DOWNLOAD_BYTES } from "../../web/web-tool-handlers-types.js";
export {
  applySchemaMetricAliases,
  capturedCollectFields,
  declaredCollectFields,
  dedupeWebCollectRecords,
  lowSignalShare,
  recordIsLowSignal,
  type WebCollectRecord
} from "./web-collect-records.js";
export { ENGAGEMENT_METRIC_ORDER } from "./web-collect-records.js";
export { runCrawl4AiDeepCollect } from "./web-crawl4ai.js";

import { handleDownloadFile } from "./web-download-handler.js";
import { handleWebCollect } from "./web-collect-handler.js";
import { handleWebFetch } from "./web-fetch-handler.js";
import { handleWebMonitor } from "./web-monitor-handler.js";
import { handleWebScrape } from "./web-scrape-handler.js";
import { handleWebSearch } from "./web-search-handler.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { resolveWebFetchMode } from "../../tool-selectors.js";
import { runFrontdoorDelegate } from "../../frontdoor-delegation.js";

const WEB_TOOL_NAMES = new Set([
  "web_search",
  "web_fetch",
  "web_collect",
  "web_scrape",
  "web_monitor",
  "download_file"
]);

/** The effect registry classifies web_fetch with this same resolver. */
export { resolveWebFetchMode } from "../../tool-selectors.js";

function withoutFrontdoorSelector(args: Record<string, unknown>): Record<string, unknown> {
  const delegated = { ...args };
  delete delegated.mode;
  delete delegated.action;
  return delegated;
}

export async function handleWebTool(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WebToolHandlerDeps
): Promise<string | null> {
  if (!WEB_TOOL_NAMES.has(name)) return null;
  if (name === "web_search") {
    return handleWebSearch(workspaceRoot, args, deps);
  }
  if (name === "web_fetch") {
    const mode = resolveWebFetchMode(args);
    if (!mode) {
      return JSON.stringify({
        success: false,
        error: "web_fetch mode must be fetch, collect, or scrape"
      });
    }
    if (mode === "collect") {
      return runFrontdoorDelegate("web_collect", () =>
        handleWebCollect(workspaceRoot, withoutFrontdoorSelector(args), deps)
      );
    }
    if (mode === "scrape") {
      return runFrontdoorDelegate("web_scrape", () =>
        handleWebScrape(workspaceRoot, withoutFrontdoorSelector(args), deps)
      );
    }
    return handleWebFetch(workspaceRoot, args, deps);
  }
  if (name === "web_collect") {
    return handleWebCollect(workspaceRoot, args, deps);
  }
  if (name === "web_scrape") {
    return handleWebScrape(workspaceRoot, args, deps);
  }
  if (name === "web_monitor") {
    return handleWebMonitor(workspaceRoot, args, deps);
  }
  if (name === "download_file") {
    return handleDownloadFile(workspaceRoot, args, {
      ...(deps.checkpointManager ? { checkpointManager: deps.checkpointManager } : {}),
      grants: deps.grants,
      deliverableScope: deps.deliverableScope
    });
  }
  return null;
}
