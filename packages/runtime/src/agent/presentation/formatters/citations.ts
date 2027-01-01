/**
 * Citation extraction from tool results — the ONE citations plane.
 *
 * Web search/fetch results pass through the event bridge as serialized
 * strings (JSON, TOON tables, or fanout sections). This module recovers the
 * structured sources — url, title, published date — so the GUI can render
 * clickable "Sources" chips without re-running anything. Local document
 * sources come from the JSON results of
 * `search_project_knowledge` / `run_analysis` here; text tools
 * (`workspace_read`, `workspace_search`) declare theirs through the dual
 * channel (`sources`).
 */

import { leadingJsonText } from "../../../utils/json-in-text.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { documentSource } from "../../../tools/document/citation-source.js";
import type { MessageCitation } from "../../../contracts/message-citation.js";
import { extractListedSourceCitations } from "./listed-source-citations.js";
import { parseToonTables } from "./toon-formatters.js";
import { decodeHtmlEntities, truncate } from "../../../utils/text-utils.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

const MAX_CITATIONS = 12; // @provenance cap

export function extractWebCitations(
  toolName: string | undefined,
  rawOutput: string,
  args?: Record<string, unknown>
): MessageCitation[] {
  if (toolName === "web_search") return dedupe(extractSearchCitations(rawOutput).map(readable));
  if (toolName === "web_fetch" || toolName === "web_scrape" || toolName === "web_monitor") {
    return dedupe(extractFetchCitations(rawOutput, args).map(readable));
  }
  // Labeled sources ([S1]…) stay uncapped: the answer cites them by label and
  // the commit rewrite (`source-label-citations.ts`) must find every one.
  if (toolName === "deep_research") {
    return dedupe(extractDeepResearchCitations(rawOutput), Number.POSITIVE_INFINITY);
  }
  // `workspace_navigate mode=knowledge` returns the same hit cards; other modes
  // carry no knowledge refs, so the extractor finds nothing there.
  if (toolName === "search_project_knowledge" || toolName === "workspace_navigate") {
    return dedupe(extractKnowledgeCitations(rawOutput), Number.POSITIVE_INFINITY);
  }
  if (toolName === "run_analysis") return dedupe(extractAnalysisCitations(rawOutput));
  if (toolName === "git" && args?.action === "pr_review") {
    return dedupe(extractGitPrReviewCitations(rawOutput));
  }
  // MCP tools declare no result shape; their linked resources arrive through
  // the dual channel (`sources`), and text results list their own sources.
  if (toolName?.startsWith("mcp_")) return dedupe(extractListedSourceCitations(rawOutput));
  return [];
}

/**
 * The citations of one result: those read from its output, then the sources
 * the tool declared. A declared source for a URL already found adds its fields
 * (a loaded page's icon) to that citation instead of repeating it.
 */
export function withDeclaredSources(
  found: readonly MessageCitation[],
  declared: readonly MessageCitation[]
): MessageCitation[] {
  const out = [...found];
  const at = new Map(out.map((citation, index) => [citation.url, index]));
  for (const source of declared) {
    const index = at.get(source.url);
    if (index === undefined) {
      at.set(source.url, out.length);
      out.push(source);
    } else {
      out[index] = { ...out[index]!, ...source };
    }
  }
  return out;
}

/** A page's own title and excerpt as people read them: search backends hand them over with HTML entities. */
function readable(citation: MessageCitation): MessageCitation {
  return {
    ...citation,
    ...(citation.title ? { title: decodeHtmlEntities(citation.title) } : {}),
    ...(citation.snippet ? { snippet: decodeHtmlEntities(citation.snippet) } : {})
  };
}

// ── local documents: knowledge hits and analysed files ──────────────────────

function parseJsonRecord(output: string): Record<string, unknown> | null {
  if (!output.trim().startsWith("{")) return null;
  try {
    const parsed = JSON.parse(leadingJsonText(output)) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch (error) {
    noteSuppressedError("citations.parseJsonRecord", error, "probe");
    return null;
  }
}

function extractKnowledgeCitations(output: string): MessageCitation[] {
  const parsed = parseJsonRecord(output);
  if (parsed?.success !== true || !Array.isArray(parsed.results)) return [];
  const citations: MessageCitation[] = [];
  for (const entry of parsed.results as Array<Record<string, unknown>>) {
    const link = typeof entry.fileLink === "string" ? entry.fileLink : "";
    if (!link.startsWith("file://")) continue;
    let absPath: string;
    try {
      absPath = fileURLToPath(link);
    } catch (error) {
      noteSuppressedError("citations.extractKnowledgeCitations", error, "probe");
      continue;
    }
    const locator = typeof entry.ref === "string" ? entry.ref : "";
    const anchor = locator.includes("#") ? locator.slice(locator.lastIndexOf("#") + 1) : null;
    const snippet = typeof entry.text === "string" ? entry.text : undefined;
    const source = documentSource(absPath, anchor, snippet);
    const label =
      typeof entry.source === "string" && /^S\d+$/.test(entry.source) ? entry.source : undefined;
    citations.push({
      url: source.url,
      title: source.title,
      ...(source.snippet ? { snippet: source.snippet } : {}),
      ...(label ? { label } : {})
    });
  }
  return citations;
}

function extractAnalysisCitations(output: string): MessageCitation[] {
  const parsed = parseJsonRecord(output);
  if (!parsed) return [];
  const files = Array.isArray(parsed.files)
    ? (parsed.files as Array<Record<string, unknown>>)
    : [parsed];
  const inputs = Array.isArray(parsed.inputs)
    ? (parsed.inputs as Array<Record<string, unknown>>)
    : [];
  return [
    ...files.map((file) => (typeof file.analyzedFile === "string" ? file.analyzedFile : "")),
    ...inputs.map((input) => (typeof input.file === "string" ? input.file : ""))
  ]
    .filter((file) => path.isAbsolute(file))
    .map((file) => {
      const source = documentSource(file);
      return { url: source.url, title: source.title };
    });
}

// ── deep_research: "[S1] Title — URL" source lines ──────────────────────────

function extractDeepResearchCitations(output: string): MessageCitation[] {
  const citations: MessageCitation[] = [];
  for (const rawLine of output.split(/\r\n|[\r\n\u2028\u2029]/)) {
    const line = rawLine.trimEnd();
    const head = /^\[(S\d+)\]/.exec(line);
    if (!head) continue;
    // The URL is the last white-space-free token; before it come `—` and the title.
    let urlStart = line.length;
    while (urlStart > head[0].length && !/\s/.test(line[urlStart - 1]!)) urlStart--;
    const url = line.slice(urlStart);
    if (urlStart === head[0].length || !/^https?:\/\/\S/.test(url)) continue;
    const beforeUrl = line.slice(head[0].length, urlStart).trimEnd();
    if (!beforeUrl.endsWith("—")) continue;
    const body = beforeUrl.slice(0, -1);
    if (body.length < 3 || !/^\s/.test(body) || !/\s$/.test(body)) continue;
    const title = body.trim();
    citations.push({ url, label: head[1]!, ...(title ? { title } : {}) });
  }
  return citations;
}

// ── git_pr_review: PR URL for GUI source chips ───────────────────────────────

function extractGitPrReviewCitations(output: string): MessageCitation[] {
  if (!output.trim().startsWith("{")) return [];
  try {
    const parsed = JSON.parse(leadingJsonText(output)) as Record<string, unknown>;
    if (parsed.success !== true) return [];
    const url = typeof parsed.url === "string" ? parsed.url.trim() : "";
    if (!url || !/^https?:\/\//i.test(url)) return [];
    const title = typeof parsed.title === "string" ? parsed.title.trim() : undefined;
    const comments = parsed.comments;
    let snippet: string | undefined;
    if (Array.isArray(comments) && comments.length > 0) {
      const first: unknown = comments[0];
      if (first && typeof first === "object" && "body" in first) {
        const body = String((first as { body?: string }).body ?? "").trim();
        if (body) snippet = truncate(body, 160, "");
      }
    }
    return [{ url, ...(title ? { title } : {}), ...(snippet ? { snippet } : {}) }];
  } catch (error) {
    noteSuppressedError("citations.extractGitPrReviewCitations", error, "probe");
    return [];
  }
}

function dedupe(citations: MessageCitation[], cap = MAX_CITATIONS): MessageCitation[] {
  const seen = new Set<string>();
  const out: MessageCitation[] = [];
  for (const citation of citations) {
    if (seen.has(citation.url)) continue;
    seen.add(citation.url);
    out.push(citation);
    if (out.length >= cap) break;
  }
  return out;
}

// ── web_fetch: the fetched URLs are the sources ─────────────────────────────

function extractFetchCitations(output: string, args?: Record<string, unknown>): MessageCitation[] {
  const urls = extractUrlArgs(args);

  return urls
    .filter((u) => /^https?:\/\//i.test(u))
    .map((url) => {
      const title = pageTitleForUrl(output, url, urls.length === 1);
      const snippet = pageSnippetForUrl(output, url, urls.length === 1);
      return {
        url,
        ...(title ? { title } : {}),
        ...(snippet ? { snippet } : {})
      };
    });
}

/** First non-heading prose line as a short hover-card excerpt. */
function pageSnippetForUrl(output: string, url: string, single: boolean): string | undefined {
  let section = output;
  if (!single) {
    const marker = `=== ${url} ===`;
    const start = output.indexOf(marker);
    if (start === -1) return undefined;
    const rest = output.slice(start + marker.length);
    const nextSection = rest.indexOf("\n=== ");
    section = nextSection === -1 ? rest : rest.slice(0, nextSection);
  }
  for (const line of section.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("===")) continue;
    return trimmed.length > 220 ? `${trimmed.slice(0, 217)}…` : trimmed;
  }
  return undefined;
}

function extractUrlArgs(args?: Record<string, unknown>): string[] {
  const out: string[] = [];
  const add = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) add(item);
      return;
    }
    if (typeof value !== "string") return;
    const trimmed = value.trim();
    if (!trimmed) return;
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        add(JSON.parse(trimmed));
        return;
      } catch {
        for (const match of trimmed.match(/https?:\/\/[^\s"'[\],]+/gi) ?? []) add(match);
        return;
      }
    }
    out.push(trimmed);
  };
  add(args?.urls);
  add(args?.url);
  return Array.from(new Set(out));
}

/** Pull the page's `# Title` heading out of the (possibly sectioned) output. */
function pageTitleForUrl(output: string, url: string, single: boolean): string | undefined {
  let section = output;
  if (!single) {
    const marker = `=== ${url} ===`;
    const start = output.indexOf(marker);
    if (start === -1) return undefined;
    const rest = output.slice(start + marker.length);
    const nextSection = rest.indexOf("\n=== ");
    section = nextSection === -1 ? rest : rest.slice(0, nextSection);
  }
  const heading = section.match(/^# (.+)$/m);
  const title = heading?.[1]?.trim();
  return title && title.length > 0 ? title : undefined;
}

// ── web_search: parse the serialized result list (JSON or TOON table) ──────

/**
 * Result rows of a web_search payload — JSON array or TOON table, single or
 * multi-query sections. The one parser for search output (citations and
 * deep_research both read it).
 */
export function parseWebSearchResults(output: string): MessageCitation[] {
  return extractSearchCitations(output);
}

function extractSearchCitations(output: string): MessageCitation[] {
  // Multi-query fanout wraps each payload in a header section.
  const sections = output.includes("=== Results for query")
    ? output.split(/^=== Results for query \d+:.*===$/m)
    : [output];

  const citations: MessageCitation[] = [];
  for (const section of sections) {
    const payload = section.trim();
    if (payload.length === 0) continue;
    citations.push(...parseSearchPayload(payload));
  }
  return citations;
}

function parseSearchPayload(payload: string): MessageCitation[] {
  // JSON array serialization.
  try {
    const parsed = JSON.parse(payload) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.flatMap((entry) => {
        if (entry === null || typeof entry !== "object") return [];
        const r = entry as Record<string, unknown>;
        if (typeof r.url !== "string" || !/^https?:\/\//i.test(r.url)) return [];
        return [
          {
            url: r.url,
            ...(typeof r.title === "string" && r.title ? { title: r.title } : {}),
            ...(typeof r.publishedAt === "string" && r.publishedAt
              ? { publishedAt: r.publishedAt }
              : {}),
            ...(typeof r.snippet === "string" && r.snippet.trim()
              ? { snippet: truncate(r.snippet.trim(), 280, "") }
              : {})
          }
        ];
      });
    }
  } catch (error) {
    // not JSON — try TOON below
    noteSuppressedError("citations.parseSearchPayload", error, "probe");
  }

  return parseToonSearchTable(payload);
}

/** Search results serialized as TOON tables (the model-context TOON setting). */
function parseToonSearchTable(payload: string): MessageCitation[] {
  return parseToonTables(payload).flatMap((table) =>
    table.rows.flatMap((row): MessageCitation[] => {
      const url = row.url ?? "";
      if (!/^https?:\/\//i.test(url)) return [];
      const title = row.title ?? "";
      const publishedAt = row.publishedAt ?? "";
      const snippet = (row.snippet ?? "").trim();
      return [
        {
          url,
          ...(title ? { title } : {}),
          ...(publishedAt ? { publishedAt } : {}),
          ...(snippet ? { snippet: truncate(snippet, 280, "") } : {})
        }
      ];
    })
  );
}
