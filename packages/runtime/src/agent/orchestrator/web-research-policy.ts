import { historyExecutedToolSinceLastUser } from "../turn/tool-call/tool-call-parsing.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";

const WEB_RESEARCH_TOOL_NAMES = new Set([
  "web_search",
  "web_fetch",
  "web_collect",
  "web_scrape",
  "web_monitor",
  // Orchestrated multi-round research — produces [S1]/[S2] sources the same
  // way as web_search/web_fetch.
  "deep_research"
]);

/**
 * True when a web-research tool completed since the latest user message.
 * Scoped to the current user turn so a prior Klima deep_research does not
 * permanently unlock citation markers for unrelated follow-ups — and so a
 * deep_research on *this* turn is recognized as real evidence.
 */
export function historyIncludesWebResearchExecution(messages: ProviderMessage[]): boolean {
  return historyExecutedToolSinceLastUser(messages, WEB_RESEARCH_TOOL_NAMES);
}
