/**
 * Local citation sources for document refs: one file URL spelling every producer and client shares.
 *
 *   file:///…/Bericht.pdf#page=4          (PDF pages — viewers honour #page)
 *   file:///…/Lizenzen.xlsx#ref=Kosten%21A5%3AF5   (any other anchor)
 */

import path from "node:path";
import { pathToFileURL } from "node:url";

import { truncate } from "../../utils/text-utils.js";
import { formatRefAnchor, parseRefAnchor, type RefAnchor } from "../../utils/document-ref.js";

export interface LocalCitationSource {
  url: string;
  title: string;
  snippet?: string;
}

const SNIPPET_CHARS = 200; // @provenance cap

export function documentSourceUrl(absPath: string, anchor?: RefAnchor | string | null): string {
  const base = pathToFileURL(absPath).toString();
  const parsed = typeof anchor === "string" ? parseRefAnchor(anchor) : (anchor ?? null);
  if (!parsed) return base;
  if (parsed.kind === "page") return `${base}#page=${parsed.from}`;
  return `${base}#ref=${encodeURIComponent(formatRefAnchor(parsed))}`;
}

export function documentSource(
  absPath: string,
  anchor?: RefAnchor | string | null,
  snippet?: string
): LocalCitationSource {
  const parsed = typeof anchor === "string" ? parseRefAnchor(anchor) : (anchor ?? null);
  const clean = snippet?.replace(/\s+/g, " ").trim();
  return {
    url: documentSourceUrl(absPath, parsed),
    title: parsed
      ? `${path.basename(absPath)} · ${formatRefAnchor(parsed)}`
      : path.basename(absPath),
    ...(clean ? { snippet: truncate(clean, SNIPPET_CHARS, "") } : {})
  };
}
