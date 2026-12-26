/**
 * Activity labels for web search / fetch / scrape and the browser frontdoor, as display-catalog phrases. Split out of `tool-labels.ts` by tool
 * family; `undefined` means "not a tool of this family".
 */

import { truncate } from "../../../utils/text-utils.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { extractQuery, extractUrls, urlHost } from "./tool-label-args.js";
import { browserActionPhrase } from "./tool-labels-browser.js";

/** One `web_fetch`, by the mode it runs in. */
function webFetchLabelPhrase(parsedArgs: Record<string, unknown>): DisplayPhrase {
  const mode =
    typeof parsedArgs.mode === "string"
      ? parsedArgs.mode.trim().toLowerCase()
      : typeof parsedArgs.action === "string"
        ? parsedArgs.action.trim().toLowerCase()
        : "fetch";
  const urls = extractUrls(parsedArgs);
  const url = urls[0];
  if (mode === "collect") {
    return urls.length > 1
      ? phrase("label.collecting_urls", { count: urls.length })
      : phrase("label.collecting_web_page");
  }
  if (mode === "scrape") {
    return url ? phrase("label.scraping_target", { target: url }) : phrase("label.scraping_page");
  }
  if (urls.length > 1) return phrase("label.fetching_urls", { count: urls.length });
  if (url) {
    try {
      const parsed = new URL(url);
      return phrase("label.fetching_target", {
        target: `${parsed.hostname}${parsed.pathname.slice(0, 30)}`
      });
    } catch {
      return phrase("label.fetching_target", { target: url.slice(0, 50) });
    }
  }
  return phrase("label.fetching_url");
}

export function webToolLabelPhrase(
  toolName: string,
  parsedArgs: Record<string, unknown>
): DisplayPhrase | undefined {
  switch (toolName) {
    case "web_search": {
      const query = extractQuery(parsedArgs);
      const isImages = parsedArgs.type === "images" || parsedArgs.kind === "images";
      if (query) {
        return phrase(isImages ? "label.searching_images_for" : "label.searching_web_for", {
          query
        });
      }
      return phrase(isImages ? "label.searching_images" : "label.searching_the_web");
    }
    case "deep_research": {
      const topic =
        typeof parsedArgs.topic === "string" ? truncate(parsedArgs.topic.trim(), 60, "") : "";
      return topic
        ? phrase("label.deep_research_topic", { topic })
        : phrase("label.running_deep_research");
    }
    case "web_fetch":
      return webFetchLabelPhrase(parsedArgs);
    case "web_scrape": {
      const host = extractUrls(parsedArgs)[0] ? urlHost(extractUrls(parsedArgs)[0]!) : undefined;
      return host !== undefined
        ? phrase("label.scraping_target", { target: host })
        : phrase("label.scraping_page");
    }
    case "web_monitor": {
      const host = extractUrls(parsedArgs)[0] ? urlHost(extractUrls(parsedArgs)[0]!) : undefined;
      return host !== undefined
        ? phrase("label.monitoring_target", { target: host })
        : phrase("label.monitoring_page");
    }
    case "browser":
      return browserActionPhrase(parsedArgs ?? {});
    case "web_collect": {
      const query = extractQuery(parsedArgs);
      return query
        ? phrase("label.collecting_pages_for", { query })
        : phrase("label.collecting_web_pages");
    }
    case "download_file": {
      const url = extractUrls(parsedArgs)[0];
      const host = url ? urlHost(url) : undefined;
      return host !== undefined
        ? phrase("label.downloading_host", { host })
        : phrase("label.downloading_file");
    }
    default:
      return undefined;
  }
}
