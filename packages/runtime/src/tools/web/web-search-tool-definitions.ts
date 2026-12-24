/**
 * LLM-facing tool schemas for the web search subsystem: web_search,
 * web_fetch, deep_research, web_collect, download_file.
 */

import { toolIcons } from "../definitions/tool-icons.js";

type WebToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

function webSearchDefinition(): WebToolDefinition {
  return {
    name: "web_search",
    description:
      "Search the internet. Returns titles, URLs, and snippets. Use for looking up documentation, error messages, APIs, or general knowledge. " +
      "Requires `query` or `queries`. When the excerpts already answer the question, answer from them with these sources and fetch no page. Put every angle of the question into `queries` in ONE call (they run in parallel), then read all chosen pages in ONE `web_fetch` with every URL in `urls` and a concrete `goal`. Tool calls in the same turn also run in parallel. " +
      'With `type: "images"` results carry direct `imageUrl` links. If a gallery renderer is listed on the current request, pass those URLs to it; otherwise summarize the results normally. When the user wants pictures, set `type: "images"`.',
    parameters: {
      type: "object" as const,
      properties: {
        query: {
          type: "string" as const,
          description: "A single search query."
        },
        queries: {
          type: "array" as const,
          items: { type: "string" as const },
          description:
            "PREFERRED for research: 2-5 search queries executed in parallel, results grouped per query."
        },
        type: {
          type: "string" as const,
          enum: ["web", "images"],
          description:
            '"images" searches for pictures and returns direct image links (`imageUrl` per result) for the inline image-gallery widget. Default: "web". Set it whenever the user wants pictures, in any language.'
        },
        allowed_domains: {
          type: "array" as const,
          items: { type: "string" as const },
          description:
            'Only return results from these domains (subdomains included), e.g. ["docs.python.org"]. Use when you know which site has the answer.'
        },
        blocked_domains: {
          type: "array" as const,
          items: { type: "string" as const },
          description: "Never return results from these domains."
        },
        recency: {
          type: "string" as const,
          enum: ["day", "week", "month", "year"],
          description:
            "Restrict results to this freshness window. Use for version-sensitive or news-like queries."
        },
        max_results: {
          type: "number" as const,
          description:
            "Optional result cap for faster searches. Use 3-5 for quick chat lookups; raise only for broad research."
        },
        page: {
          type: "number" as const,
          description:
            "1-based result page (default 1). Use this instead of repeating the same query to see later results."
        },
        source_kind: {
          type: "string" as const,
          enum: ["academic", "news", "docs", "official"],
          description:
            "Keep results from a source class: academic (arxiv/.edu), news, docs, or official (.gov)."
        },
        similar_to: {
          type: "string" as const,
          description: "Re-rank results toward pages similar to this URL (same host/path tokens)."
        }
      },
      required: []
    } as const
  };
}

function webFetchDefinition(): WebToolDefinition {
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
      },
      required: []
    } as const
  };
}

function deepResearchDefinition(): WebToolDefinition {
  return {
    name: "deep_research",
    description:
      "Autonomous multi-round web research in ONE call: plans queries from several angles, reads the best sources across them, analyzes coverage gaps and follows up, then cross-checks the key claims (confirmed / conflicting / uncovered) — the full readings go to a per-run report file. " +
      "Use for BROAD or COMPARATIVE research (reports, presentations, 'compare X vs Y', several products or sources, due diligence, state-of-the-art overviews): one call does the work of many web_search/web_fetch rounds, so do not loop those yourself; write the answer from its result. " +
      "For a single quick fact, use web_search directly. After deep_research returns, synthesize the answer citing the sources by their labels, e.g. [S1] or [S2, S5].",
    parameters: {
      type: "object" as const,
      properties: {
        topic: {
          type: "string" as const,
          description:
            "The research topic or question, stated concretely. Copy proper nouns and exact person/company/product names verbatim from the user's request; never correct, translate, or substitute them."
        },
        focus: {
          type: "string" as const,
          description:
            "Optional: which facts matter (pricing, pros/cons, timeline, alternatives, criticism…). Sharpens both queries and digests."
        },
        entity: {
          type: "string" as const,
          description:
            "Optional: when the research is about ONE named person, company or product, its exact name verbatim from the user's request. Every query keeps it and sources that do not name it are skipped, so namesakes never mix in."
        },
        max_rounds: {
          type: "number" as const,
          description: "Search→read→gap-analysis rounds, 1-10 (default 6)."
        },
        source_kind: {
          type: "string" as const,
          enum: ["academic", "news", "docs", "official"],
          description: "Restrict inner web_search results to this source class."
        },
        allowed_domains: {
          type: "array" as const,
          items: { type: "string" as const },
          description: "Only search these domains (passed through to web_search)."
        },
        blocked_domains: {
          type: "array" as const,
          items: { type: "string" as const },
          description: "Never use results from these domains."
        },
        recency: {
          type: "string" as const,
          enum: ["day", "week", "month", "year"],
          description:
            "Only results published within this window (news, latest releases, current prices)."
        },
        similar_to: {
          type: "string" as const,
          description: "Re-rank inner search results toward this seed URL."
        },
        min_sources: {
          type: "number" as const,
          description:
            "Floor: keep researching at least until this many sources are read. Not a stop — see stop_when."
        },
        min_confidence: {
          type: "number" as const,
          description:
            "Floor: keep researching at least until source coverage (0-1: sources read, distinct sites, official/academic sources) reaches this. Not a stop — see stop_when."
        },
        stop_when: {
          type: "string" as const,
          enum: ["saturated", "sources", "confidence", "both"],
          description:
            "When to end: saturated (default — research until new rounds add nothing, floors are minimums), or stop as soon as the sources / confidence / both floors are met."
        }
      },
      required: ["topic"]
    } as const
  };
}

function webCollectDefinition(): WebToolDefinition {
  return {
    name: "web_collect",
    description:
      "Collect structured data from one or more web pages and persist it to a JSONL ledger in the workspace. Use this instead of repeated browser screenshots when the user asks to gather/analyze many posts, comments, likes, reviews, products, listings, profile feeds, timelines, or dynamic/infinite-scroll website data. German trigger examples: sammle Beiträge, extrahiere Kommentare/Likes, analysiere Profil, erstelle Dashboard aus Website-Daten, notiere alles. Uses Crawl4AI when installed, then falls back to safe text fetching.",
    parameters: {
      type: "object" as const,
      properties: {
        url: {
          type: "string" as const,
          description: "A single URL to collect from."
        },
        urls: {
          type: "array" as const,
          items: { type: "string" as const },
          description: "Optional list of 2-4 URLs to collect in one run."
        },
        goal: {
          type: "string" as const,
          description:
            "The data to collect, e.g. posts with likes/comments, product listings, reviews, comments, profile timeline entries."
        },
        schema: {
          type: "object" as const,
          description:
            "Optional JSON schema describing desired records. The collector records this in the summary and uses it as extraction guidance when Crawl4AI is available."
        },
        max_items: {
          type: "number" as const,
          description: "Maximum records to persist across all pages. Default 100, max 500."
        },
        path: {
          type: "string" as const,
          description:
            "Optional destination JSONL path relative to the workspace. Default: .mokun/web-collections/<site>-<timestamp>.jsonl"
        },
        use_crawl4ai: {
          type: "boolean" as const,
          description:
            "Whether to try local Crawl4AI first. Defaults to true; if Crawl4AI is unavailable the tool falls back automatically."
        }
      },
      required: []
    } as const
  };
}

function webScrapeDefinition(): WebToolDefinition {
  return {
    name: "web_scrape",
    description:
      "Extract structured records from one page (headings, lists, posts, optional regex fields) without writing a JSONL ledger. For a persisted dataset across many posts/pages, collect into a JSONL ledger instead.",
    parameters: {
      type: "object" as const,
      properties: {
        url: {
          type: "string" as const,
          description: "The page to scrape."
        },
        fields: {
          type: "array" as const,
          items: { type: "string" as const },
          description: "Optional field names to keep (price, likes, title, …)."
        },
        selectors: {
          type: "object" as const,
          description: "Optional map of field name → regex applied to the page markdown."
        },
        max_items: {
          type: "number" as const,
          description: "Maximum records to return. Default 50, max 200."
        },
        render_javascript: {
          type: "boolean" as const,
          description: "Render with Crawl4AI when the static HTML is a JS shell."
        }
      },
      required: ["url"]
    } as const
  };
}

function webMonitorDefinition(): WebToolDefinition {
  return {
    name: "web_monitor",
    description:
      "Fetch a URL, snapshot it under .mokun/web-monitor/, and report whether it changed since the last call. On-demand only — not a background watcher. Use when the user asks to watch/monitor a page for changes.",
    parameters: {
      type: "object" as const,
      properties: {
        url: {
          type: "string" as const,
          description: "The page to snapshot."
        },
        path: {
          type: "string" as const,
          description:
            "Optional workspace-relative snapshot path. Default: .mokun/web-monitor/<hash>.json"
        }
      },
      required: ["url"]
    } as const
  };
}

function downloadFileDefinition(): WebToolDefinition {
  return {
    name: "download_file",
    description:
      "Download a file from a URL and save it to the workspace. Use for images (PNG, JPG, SVG, GIF, WebP), fonts, zip archives, or any binary file. web_fetch is text-only — always use download_file for non-text assets.\n\nIf `path` is omitted, the file keeps the basename of the URL.\n\nIf download_file fails or returns a suspiciously small file (HTML error page): use shell_exec with `curl -sLI <url>` (inside the sandbox the network reaches package registries only, so retry with escalate=true after a denial) to inspect redirect chains and find the real download URL. Many asset sites redirect through CDN or require following a chain of 2-3 redirects before reaching the actual file. If the page uses JavaScript to generate download links, use web_fetch on the asset page first to extract any direct URLs from the HTML.",
    parameters: {
      type: "object" as const,
      properties: {
        url: {
          type: "string" as const,
          description: "The URL to download."
        },
        path: {
          type: "string" as const,
          description:
            "Optional destination path relative to the workspace root (e.g. assets/sprites/hero.png). Auto-derived from the URL basename when omitted."
        }
      },
      required: ["url"]
    } as const
  };
}

export function createWebSearchToolDefinitions(): WebToolDefinition[] {
  return [
    webSearchDefinition(),
    webFetchDefinition(),
    deepResearchDefinition(),
    webCollectDefinition(),
    webScrapeDefinition(),
    webMonitorDefinition(),
    downloadFileDefinition()
  ];
}

export const WEB_SEARCH_TOOL_DEFINITIONS_ICONS = toolIcons({
  web: [
    "web_search",
    "web_fetch",
    "deep_research",
    "web_collect",
    "web_scrape",
    "web_monitor",
    "download_file"
  ]
});
