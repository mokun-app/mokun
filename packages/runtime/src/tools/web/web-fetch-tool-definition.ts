/** The LLM-facing schema of `web_fetch`. */

import type { WebToolDefinition } from "./web-search-types.js";

/** The `web_fetch` parameters of the collect and scrape modes. */
function webFetchExtractionProperties() {
  return {
    schema: {
      type: "object" as const,
      description: "Collector schema when mode is collect."
    },
    max_items: {
      type: "number" as const,
      description: "Maximum records for collect/scrape."
    },
    path: {
      type: "string" as const,
      description: "Collector JSONL path when mode is collect."
    },
    use_crawl4ai: {
      type: "boolean" as const,
      description: "Try Crawl4AI for collect mode (default true)."
    },
    fields: {
      type: "array" as const,
      items: { type: "string" as const },
      description: "Field names to keep (scrape) or every record must carry (collect)."
    },
    selectors: {
      type: "object" as const,
      description: "Regex field selectors when mode is scrape."
    }
  };
}

export function webFetchDefinition(): WebToolDefinition {
  return {
    name: "web_fetch",
    description:
      "Fetch the content of one or more URLs as structured Markdown. Requires `url` or `urls` in every mode — goal, fields and engine flags never name a page. Headings, links, lists, code blocks, and tables preserved; PDFs are converted to text. Cannot handle images or other binary files; use download_file for those. For a page's raw HTML (CSS selectors, DOM inspection), save it unconverted with `download_file` and a `path` ending in `.html`, if that tool is offered. " +
      "Read every page you chose in ONE call: all URLs in `urls` (up to 4, fetched in parallel; pages from recent search results are usually served from cache). Never fetch one URL per turn. " +
      "`goal` names the facts you need: a page longer than the result budget is digested or cut to goal-relevant passages, and a generic research goal applies when it is omitted. `notes_path` keeps what was read: each page's excerpt is appended to that file (the full page goes under `.mokun/research/sources/` when the excerpt cut it) and the result names it. JavaScript-heavy pages: set `render_javascript` or retry after the JS-shell note.",
    parameters: {
      type: "object" as const,
      properties: {
        url: {
          type: "string" as const,
          description: "A single URL to fetch."
        },
        urls: {
          type: "array" as const,
          items: { type: "string" as const },
          description: "PREFERRED for multiple sources: 2-4 URLs fetched in parallel."
        },
        mode: {
          type: "string" as const,
          enum: ["fetch", "collect", "scrape"],
          description:
            "Canonical web frontdoor mode. fetch (default) returns page text; collect delegates to the persisted JSONL collector; scrape delegates to one-page structured extraction."
        },
        goal: {
          type: "string" as const,
          description:
            "What facts you need from the page(s) (pros/cons, features, pricing, dates, citations). Long pages are digested or cut to goal-relevant passages; a generic research goal applies when omitted."
        },
        notes_path: {
          type: "string" as const,
          description:
            "Optional `.md` file inside `.mokun/research/` that receives the page excerpts, e.g. `.mokun/research/notes.md`."
        },
        render_javascript: {
          type: "boolean" as const,
          description:
            "Render the page with Crawl4AI (headless JS) when static HTML is a shell. Auto-tried when the static fetch looks empty."
        },
        crawl_depth: {
          type: "number" as const,
          description:
            "Follow markdown links 1-3 hops (same host by default). Use for a small crawl graph instead of many separate fetches."
        },
        crawl_max_pages: {
          type: "number" as const,
          description: "Cap on crawl pages (default 6, max 12)."
        },
        crawl_same_host: {
          type: "boolean" as const,
          description: "Stay on the start URL's host (default true)."
        },
        headers: {
          type: "object" as const,
          description:
            "Optional allowlisted request headers: authorization, cookie, x-api-key. User-supplied only; authed fetches are not cached."
        },
        ...webFetchExtractionProperties()
      },
      required: []
    } as const
  };
}
