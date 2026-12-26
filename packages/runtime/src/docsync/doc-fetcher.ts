import { createHash } from "node:crypto";

import type { ResolveHost } from "../utils/url-guard.js";
import {
  CappedHttpError,
  createPublicHttpsAdmission,
  fetchCappedGuarded,
  type AdmissionVerdict,
  type CappedResponse
} from "../utils/guarded-fetch.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { DocSource, FetchedDocPage } from "./types.js";
import { htmlToMarkdown, looksLikeHtml } from "../utils/html-to-markdown.js";

/** Per-page metadata from a previous sync, used for conditional fetching. */
export interface PreviousPageMeta {
  contentHash?: string | undefined;
  etag?: string | undefined;
}

export interface DocFetchResult {
  pages: FetchedDocPage[];
  /** Slugs that were re-checked but unchanged (304 or identical hash). */
  unchanged: string[];
}

export interface DocFetcher {
  fetchPages(input: {
    source: DocSource;
    tech: string;
    version: string;
    timeoutMs?: number;
    previous?: Map<string, PreviousPageMeta>;
  }): Promise<FetchedDocPage[] | DocFetchResult>;
}

/** Normalize either fetcher return shape (back-compat with simple fetchers). */
export function normalizeFetchResult(result: FetchedDocPage[] | DocFetchResult): DocFetchResult {
  if (Array.isArray(result)) return { pages: result, unchanged: [] };
  return result;
}

/** @provenance cap — one fetched doc body (a page or llms-full.txt) read at most this far. */
const MAX_DOC_BODY_BYTES = 8 * 1024 * 1024;
const LLMS_FULL_SLUG = "llms-full";
const USER_AGENT = "mokun-docsync/0.2";

/** A docs source is public https: sources come from a workspace file a cloned repo controls. */
class DocAddressRefused extends Error {
  constructor(url: URL, verdict: AdmissionVerdict) {
    super(`Docs address ${url.origin} refused (${verdict})`);
    this.name = "DocAddressRefused";
  }
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export class HttpDocFetcher implements DocFetcher {
  private readonly admission: (url: URL) => Promise<AdmissionVerdict | null>;

  constructor(options: { resolveHost?: ResolveHost } = {}) {
    this.admission = createPublicHttpsAdmission(options.resolveHost);
  }

  /** GET one doc address: public https only, every redirect hop re-checked, body capped while read. */
  private get(url: string, timeoutMs: number, etag?: string): Promise<CappedResponse | null> {
    return fetchCappedGuarded(new URL(url), {
      guard: {
        admit: async (hop) => {
          const verdict = await this.admission(hop);
          return verdict && { url: hop, verdict };
        }
      },
      refusalError: ({ url: refused, verdict }) => new DocAddressRefused(refused, verdict),
      maxBytes: MAX_DOC_BODY_BYTES,
      timeoutMs,
      userAgent: USER_AGENT,
      ...(etag ? { headers: { "if-none-match": etag } } : {}),
      passStatuses: [304]
    });
  }

  async fetchPages(input: {
    source: DocSource;
    tech: string;
    version: string;
    timeoutMs?: number;
    previous?: Map<string, PreviousPageMeta>;
  }): Promise<DocFetchResult> {
    const timeoutMs = input.timeoutMs ?? 15000;

    // llms.txt-first: llms-full.txt is the whole documentation as clean,
    // agent-optimized markdown in ONE file — strictly better than scraping
    // page HTML. Probed automatically; explicit llmsFullPath overrides.
    const llmsFull = await this.tryFetchLlmsFull(input, timeoutMs);
    if (llmsFull) return llmsFull;

    const pages: FetchedDocPage[] = [];
    const unchanged: string[] = [];

    for (const page of input.source.pages) {
      const url = `${input.source.baseUrl}${page.path}`;
      const previous = input.previous?.get(page.slug);

      let response: CappedResponse | null;
      try {
        // Conditional fetch: skip download + re-chunk when the source says
        // nothing changed.
        response = await this.get(url, timeoutMs, previous?.etag);
      } catch (error) {
        if (error instanceof CappedHttpError) {
          if (page.required) {
            throw new Error(`Required doc page failed: ${url} (${error.status})`);
          }
          continue;
        }
        throw error;
      }

      if (!response) {
        if (page.required) throw new Error(`Required doc page too large: ${url}`);
        continue;
      }
      if (response.status === 304) {
        unchanged.push(page.slug);
        continue;
      }

      const body = response.body.toString("utf8");
      // Store markdown, not tag soup — searchable and token-efficient.
      const content = looksLikeHtml(body) ? htmlToMarkdown(body) : body;
      const contentHash = sha256(content);

      // Same content as last sync → no re-chunk needed.
      if (previous?.contentHash && previous.contentHash === contentHash) {
        unchanged.push(page.slug);
        continue;
      }

      const etag = response.headers.get("etag") ?? undefined;
      pages.push({
        sourceId: input.source.id,
        tech: input.tech,
        version: input.version,
        slug: page.slug,
        url,
        content,
        contentHash,
        ...(etag ? { etag } : {}),
        fetchedAt: Date.now(),
        trust: input.source.trust
      });
    }

    return { pages, unchanged };
  }

  private async tryFetchLlmsFull(
    input: {
      source: DocSource;
      tech: string;
      version: string;
      previous?: Map<string, PreviousPageMeta>;
    },
    timeoutMs: number
  ): Promise<DocFetchResult | null> {
    const path = input.source.llmsFullPath ?? "/llms-full.txt";
    const url = `${input.source.baseUrl}${path}`;
    const previous = input.previous?.get(LLMS_FULL_SLUG);

    try {
      const response = await this.get(url, timeoutMs, previous?.etag);
      if (response?.status === 304) {
        return { pages: [], unchanged: [LLMS_FULL_SLUG] };
      }
      if (!response) return null;

      const body = response.body.toString("utf8");
      // Sanity checks: must be reasonably sized markdown-ish text, not an
      // HTML 404 page served with a 200.
      if (body.length < 200) return null;
      if (looksLikeHtml(body)) return null;

      const contentHash = sha256(body);
      if (previous?.contentHash && previous.contentHash === contentHash) {
        return { pages: [], unchanged: [LLMS_FULL_SLUG] };
      }

      const etag = response.headers.get("etag") ?? undefined;
      return {
        pages: [
          {
            sourceId: input.source.id,
            tech: input.tech,
            version: input.version,
            slug: LLMS_FULL_SLUG,
            url,
            content: body,
            contentHash,
            ...(etag ? { etag } : {}),
            fetchedAt: Date.now(),
            trust: input.source.trust
          }
        ],
        unchanged: []
      };
    } catch (error) {
      // Probe failure is expected for sites without llms.txt support; a
      // refused address is noted, and the page loop meets the same refusal.
      noteSuppressedError(
        "doc-fetcher.llms-full-probe",
        error,
        error instanceof DocAddressRefused ? "best-effort" : "probe"
      );
      return null;
    }
  }
}
