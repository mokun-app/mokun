/**
 * Attachment citations — the citation plane's document half.
 *
 * Each attachment of a turn gets a source label (`A1`, `A2`, …) in DOC_CONTEXT
 * and the manifest; the model cites `[A1]` or `[A1 p. 3]`. At commit the
 * runtime rewrites those markers into the numbered markers every client
 * already renders (`[n]`), numbered AFTER the turn's web / tool sources, and
 * attaches the matching sources (file URL + page anchor, title, snippet) to
 * the answer. Clients stay renderers; numbering is decided here once.
 */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { documentSource, documentSourceUrl } from "../../../tools/document/citation-source.js";
import { formatRefAnchor, parseRefAnchor, type RefAnchor } from "../../../utils/document-ref.js";

import type { MessageCitation } from "../../../contracts/agent-state.js";
import { carriedLabelCitations } from "./source-label-citations.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

export interface AttachmentCitationSource {
  label: string;
  filename: string;
  /** Absolute durable path. */
  path: string;
  /** Page / slide / sheet texts for snippets, 1-based `index`. */
  units?: ReadonlyArray<{ index: number; text: string; kind?: string }>;
}

/**
 * `[A1]`, `[A2 p. 3]`, `[A1, S. 4]`, `[A3 slide 2]`, `[A1 Kosten!C14]`,
 * `[A1 table 2]` — unit words are marker syntax, not intent. The unit part is
 * parsed by the document ref grammar (`utils/document-ref.ts`).
 */
const ATTACHMENT_MARKER_RE = /\[(A\d{1,2})(?:\s*[,;:·#]?\s*([^[\]\n]{1,60}?))?\](?!\()/gi;
/**
 * A unit number in any language's wording — "p. 3", "S. 4", "pág. 2",
 * "第3页", "3ページ", "стр. 5": a short word (or none) around one number.
 * The word is not read; the number is the page.
 */
const NUMBERED_UNIT_RE = /^(?:\p{L}{1,12}\.?\s*)?(\d{1,4})(?:\s*\p{L}{1,4}\.?)?$/u;
/**
 * Folder-file markers: `[Lizenzen.xlsx · Kosten!C5]`, `[Lizenzen.xlsx#Kosten!C5]`,
 * `[Bericht.pdf S. 4]`, `[Vertrag.docx]`. Only files a tool read or found this
 * turn resolve — a marker for an unknown file stays as written.
 */
const FOLDER_MARKER_RE =
  /\[([^[\]\n#·]{1,120}?\.[A-Za-z][A-Za-z0-9]{1,4})(?:\s*[#·,;:]\s*|\s+)?([^[\]\n]{1,60}?)?\](?!\()/g;

const SNIPPET_CHARS = 160; // @provenance cap

/**
 * Unit text → anchor: a numbered unit is a page in every language (the unit
 * word is not read, so "Folie 7" and "diapositiva 7" resolve alike); anything
 * else (sheet!cell, ranges) goes to the document ref grammar.
 */
function unitAnchor(unitText: string | undefined): RefAnchor | null {
  const text = unitText?.trim();
  if (!text) return null;
  const numbered = NUMBERED_UNIT_RE.exec(text);
  if (numbered) return { kind: "page", from: Number(numbered[1]), to: Number(numbered[1]) };
  return parseRefAnchor(text);
}

function citationUrl(source: AttachmentCitationSource, anchor: RefAnchor | null): string {
  return anchor ? documentSourceUrl(source.path, anchor) : pathToFileURL(source.path).toString();
}

function snippetFor(
  source: AttachmentCitationSource,
  anchor: RefAnchor | null
): string | undefined {
  const unit =
    anchor?.kind === "page"
      ? anchor.from
      : anchor?.kind === "slide" || anchor?.kind === "section"
        ? anchor.index
        : undefined;
  const text =
    unit !== undefined
      ? source.units?.find((entry) => entry.index === unit)?.text
      : source.units?.[0]?.text;
  const clean = text?.replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, SNIPPET_CHARS) : undefined;
}

/**
 * One citation per URL, in first-cited order. A later duplicate still lends
 * its site icon: a page is usually a search hit before it is loaded.
 */
function dedupeByUrl(citations: readonly MessageCitation[]): MessageCitation[] {
  const byUrl = new Map<string, MessageCitation>();
  for (const citation of citations) {
    const first = byUrl.get(citation.url);
    if (!first) byUrl.set(citation.url, citation);
    else if (!first.favicon && citation.favicon) {
      byUrl.set(citation.url, { ...first, favicon: citation.favicon });
    }
  }
  return [...byUrl.values()];
}

/**
 * Rewrite attachment markers into numbered citations. `turnCitations` are the
 * sources clients already number for this answer (tool results since the
 * user message) — attachment sources continue that numbering.
 */
export function resolveAttachmentCitations(
  text: string,
  sources: readonly AttachmentCitationSource[],
  turnCitations: readonly MessageCitation[]
): { text: string; citations: MessageCitation[] } {
  if (!text) return { text, citations: [] };
  const known = dedupeByUrl(turnCitations);
  const citations: MessageCitation[] = [];
  const numberByUrl = new Map<string, number>(
    known.map((citation, index) => [citation.url, index + 1])
  );
  const numberFor = (url: string, make: () => MessageCitation): number => {
    let number = numberByUrl.get(url);
    if (number === undefined) {
      citations.push(make());
      number = known.length + citations.length;
      numberByUrl.set(url, number);
    }
    return number;
  };

  let rewritten = text;
  if (sources.length > 0 && /\[A\d/i.test(rewritten)) {
    const byLabel = new Map(sources.map((source) => [source.label.toUpperCase(), source]));
    rewritten = rewritten.replace(
      ATTACHMENT_MARKER_RE,
      (marker, label: string, unitText?: string) => {
        const source = byLabel.get(label.toUpperCase());
        if (!source) return marker;
        const anchor = unitAnchor(unitText);
        if (unitText?.trim() && !anchor) return marker;
        const url = citationUrl(source, anchor);
        const number = numberFor(url, () => {
          const snippet = snippetFor(source, anchor);
          return {
            url,
            title: anchor ? `${source.filename} · ${formatUnitLabel(anchor)}` : source.filename,
            ...(snippet ? { snippet } : {})
          };
        });
        return `[${number}]`;
      }
    );
  }

  // Folder files the turn's tools read or found (file: sources) — by file name.
  const fileSources = new Map<string, string>();
  for (const citation of known) {
    if (!citation.url.startsWith("file:")) continue;
    try {
      const absPath = fileURLToPath(citation.url.split("#")[0]!);
      fileSources.set(path.basename(absPath).toLowerCase(), absPath);
    } catch (error) {
      noteSuppressedError("attachment-citations.resolveAttachmentCitations", error, "probe");
      continue;
    }
  }
  if (fileSources.size > 0) {
    rewritten = rewritten.replace(
      FOLDER_MARKER_RE,
      (marker, fileName: string, unitText?: string) => {
        const absPath = fileSources.get(fileName.trim().toLowerCase());
        if (!absPath) return marker;
        const anchor = unitAnchor(unitText);
        if (unitText?.trim() && !anchor) return marker;
        const source = documentSource(absPath, anchor);
        const number = numberFor(source.url, () => ({ url: source.url, title: source.title }));
        return `[${number}]`;
      }
    );
  }
  return { text: rewritten, citations };
}

function formatUnitLabel(anchor: RefAnchor): string {
  return anchor.kind === "page" && anchor.from === anchor.to
    ? String(anchor.from)
    : formatRefAnchor(anchor);
}

/**
 * Tool sources clients will number before this answer: those since the last
 * user message or the last visible answer (clients hand pending sources to
 * each answer and start over). Prose that carries tool calls is narration
 * between tool steps, not an answer: the sources pass on to the answer after it.
 */
export function turnToolCitations(
  messages: ReadonlyArray<{
    role: string;
    text?: string;
    citations?: MessageCitation[];
    toolCalls?: readonly unknown[];
  }>
): MessageCitation[] {
  const collected: MessageCitation[] = [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role === "user") break;
    if (message.role === "assistant" && message.text?.trim() && !message.toolCalls?.length) break;
    if (message.role === "tool" && message.citations?.length) {
      collected.unshift(...message.citations);
    }
  }
  return collected;
}

/** Tool sources since the last user message, in order. */
function requestToolCitations(
  messages: ReadonlyArray<{ role: string; citations?: MessageCitation[] }>
): MessageCitation[] {
  const start = messages.findLastIndex((message) => message.role === "user") + 1;
  return messages
    .slice(start)
    .flatMap((message) => (message.role === "tool" ? (message.citations ?? []) : []));
}

/**
 * The tool sources one answer numbers: the pending ones, then earlier sources
 * of the same request its explicit `[Sn]` labels name ({@link carriedLabelCitations}).
 */
export function answerCitationBase(
  messages: Parameters<typeof turnToolCitations>[0],
  text: string
): MessageCitation[] {
  const pending = turnToolCitations(messages);
  return [...pending, ...carriedLabelCitations(text, pending, requestToolCitations(messages))];
}

/**
 * Every source one answer's `[n]` markers index, in their numbering: the
 * turn's tool sources (URL-deduped), then the answer's own. Carried on the
 * answer itself, so a client that does not collect tool sources (the phone)
 * still resolves every number.
 */
export function answerSourceList(
  turnCitations: readonly MessageCitation[],
  own: readonly MessageCitation[]
): MessageCitation[] {
  return dedupeByUrl([...turnCitations, ...own]);
}
