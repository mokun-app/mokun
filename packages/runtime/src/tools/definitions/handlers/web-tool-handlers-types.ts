import type { SearchCallOptions } from "../../web/web-search.js";
import type { WebFetchPageResult } from "../../web/web-fetch-result.js";
import type { ChatDeliverableScope } from "../../../chat/chat-session-layout.js";
import type { PassageEmbedder } from "../../web/web-passage-select.js";
import type { WorkspaceGrant } from "./sandbox-roots.js";

/** URLs one web_fetch call reads; callers with more batch by this size. */
export const WEB_FANOUT_MAX_URLS = 4; // @provenance contract the web_fetch missing-target error tells the model "2-4"

/**
 * Queries one web_search call runs in parallel; the airlock reports the rest as not run.
 * @provenance cap
 */
export const WEB_FANOUT_MAX_QUERIES = 5;

/**
 * Entries of `allowed_domains` / `blocked_domains` one web_search call applies.
 * @provenance cap
 */
export const WEB_DOMAIN_LIST_MAX = 20;

export interface WebToolHandlerDeps {
  workspaceRoot: string;
  webSearch: {
    search: (q: string, options?: SearchCallOptions) => Promise<string>;
    fetchUrl: (url: string, extraHeaders?: Record<string, string>) => Promise<WebFetchPageResult>;
    /** The icon of a page that was read (`web-page-favicon.ts`); absent = sources keep their letter. */
    favicon?: (page: WebFetchPageResult) => Promise<string | null>;
  };
  summarizeWebContent?: (content: string, goal: string, url: string) => Promise<string | null>;
  /** Local embedder that ranks a page's passages beside the lexical score; absent = lexical only. */
  passageEmbedder?: PassageEmbedder | undefined;
  /** Optional override for accumulated research notes (workspace-relative). */
  researchNotesPath?: string | undefined;
  /** Fetch-engine preference; "donsetch-first" skips the static attempt, default "auto" escalates on triggers. */
  webFetchEngine?: "auto" | "donsetch-first" | "donsetch" | "crawl4ai" | "static" | undefined;
  checkpointManager?: {
    recordBeforeWrite(filePath: string): void;
  };
  /** Write grants (the chat working folder) a download may target. */
  grants?: readonly WorkspaceGrant[] | undefined;
  /** Chat session marker; absent on the code surface. */
  deliverableScope?: ChatDeliverableScope | null | undefined;
}
/**
 * Hard ceiling for download_file — protects disk and memory from runaway assets.
 * @provenance cap
 */
export const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;
