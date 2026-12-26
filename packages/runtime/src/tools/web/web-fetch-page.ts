/**
 * One attempt at fetching a page and reading its body: Markdown, JSON, PDF or
 * plain text, in the page's own charset.
 */

import { currentHopAdmission, toolCallTimeoutSignal } from "../../utils/tool-call-context.js";
import { htmlToMarkdown, extractTitle } from "../../utils/html-to-markdown.js";
import { declaredIconHrefs } from "../page-declared-icons.js";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { webFetchPageMeta } from "./web-fetch-result.js";
import {
  extractPdfResponse,
  FETCH_READ_MAX_CHARS,
  HTML_CONVERT_MAX_CHARS,
  formatHtmlSkeleton,
  looksLikeJsShell,
  looksLikeThinMarkdown,
  readBodyPrefix,
  TEXT_BODY_MAX_BYTES
} from "./web-search-page-fetch.js";
import { safeFetch } from "./web-search-ssrf.js";
import type { WebFetchResult } from "./web-search-types.js";

export async function fetchPageOnce(
  url: string,
  extraHeaders?: Record<string, string>
): Promise<WebFetchResult> {
  const { response, requestedUrl, finalUrl } = await safeFetch(
    url,
    {
      headers: {
        "User-Agent": "Mokun/1.0 (Agent Content Fetcher)",
        Accept: "text/markdown,text/html,application/json,application/pdf,*/*",
        ...(extraHeaders ?? {})
      },
      signal: toolCallTimeoutSignal(20_000)
    },
    currentHopAdmission()
  );

  const resolvedMeta = webFetchPageMeta({ requestedUrl, finalUrl });

  if (!response.ok) {
    // 4xx won't improve on retry; surface immediately. 5xx throws to retry.
    if (response.status >= 500) {
      throw new Error(
        `HTTP ${response.status}${response.statusText ? `: ${response.statusText}` : ""}`
      );
    }
    return {
      success: false,
      error: `HTTP ${response.status}${response.statusText ? `: ${response.statusText}` : ""}`,
      ...resolvedMeta
    };
  }

  const contentType = (response.headers.get("content-type") || "").toLowerCase();

  if (contentType.includes("application/json")) {
    const body = await decodeResponseText(response, contentType);
    return {
      success: true,
      content: prettyJson(body).slice(0, FETCH_READ_MAX_CHARS),
      ...resolvedMeta
    };
  }

  if (contentType.includes("application/pdf")) {
    const pdf = await extractPdfResponse(response, finalUrl);
    return { ...pdf, ...resolvedMeta };
  }

  if (contentType.includes("text/markdown") || contentType.includes("text/plain")) {
    const text = await decodeResponseText(response, contentType);
    return {
      success: true,
      content: truncate(text.trim(), FETCH_READ_MAX_CHARS, ""),
      ...resolvedMeta
    };
  }

  // Cap the converter's input: only the first FETCH_READ_MAX_CHARS of OUTPUT survive
  // anyway, and regex passes over multi-megabyte pages are pure waste.
  const html = (await decodeResponseText(response, contentType)).slice(0, HTML_CONVERT_MAX_CHARS);
  return htmlPageResult(html, finalUrl, resolvedMeta);
}

/** A fetched HTML page as Markdown, with the advisories for a page that barely converts. */
function htmlPageResult(
  html: string,
  finalUrl: string,
  resolvedMeta: ReturnType<typeof webFetchPageMeta>
): WebFetchResult {
  let markdown = htmlToMarkdown(html, { baseUrl: finalUrl, article: true });
  // Pages whose body doesn't start with a heading still benefit from one.
  const title = extractTitle(html);
  if (title && !markdown.startsWith("#")) {
    markdown = `# ${title}\n\n${markdown}`;
  }
  markdown = markdown.slice(0, FETCH_READ_MAX_CHARS);
  // Appended AFTER the cap so the advisory can never be truncated away.
  const jsShell = looksLikeJsShell(html, markdown);
  const thinMarkdown = looksLikeThinMarkdown(html, markdown);
  if (jsShell) {
    markdown += `\n\n[note: this page appears to be JavaScript-rendered — the static HTML contains almost no readable content. Retry with web_fetch render_javascript:true (Crawl4AI when installed), or a browser MCP.]`;
  }
  if (thinMarkdown) {
    markdown += `\n\n${formatHtmlSkeleton(html)}`;
  }
  const icons = declaredIconHrefs(html, finalUrl);
  return {
    success: true,
    content: markdown,
    ...resolvedMeta,
    ...(icons.length > 0 ? { icons } : {})
  };
}

/** JSON indented for reading; a body cut at the download cap or malformed stays as sent. */
function prettyJson(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch (error) {
    noteSuppressedError("web-fetch-page.prettyJson", error, "probe");
    return body;
  }
}

/**
 * Body text in the page's own charset. `Response.text()` always decodes
 * UTF-8, so Shift_JIS / EUC-JP / GBK / Big5 / windows-1251 pages came back
 * garbled. Charset from Content-Type, else an HTML <meta charset>, else UTF-8.
 */
export async function decodeResponseText(response: Response, contentType: string): Promise<string> {
  const bytes = await readBodyPrefix(response, TEXT_BODY_MAX_BYTES);
  const declared =
    /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1] ??
    /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(
      bytes.subarray(0, 4096).toString("latin1")
    )?.[1];
  const label = declared?.toLowerCase();
  if (label && label !== "utf-8" && label !== "utf8") {
    try {
      return new TextDecoder(label as ConstructorParameters<typeof TextDecoder>[0]).decode(bytes);
    } catch (error) {
      noteSuppressedError("web-fetch-page.decodeResponseText", error, "probe");
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}
