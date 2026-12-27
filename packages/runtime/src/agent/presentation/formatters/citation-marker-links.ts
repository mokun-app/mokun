/**
 * Citation links — the last step of the answer citation plane. The label and
 * attachment rewrites leave numbered `[n]` markers; this turns every marker and
 * bare address that names one of the answer's sources into `[n](<url>)`, so a
 * client renders a committed answer as stored. Nothing is guessed: an answer
 * without markers keeps its text, and its sources ride on `citations`.
 */

import type { MessageCitation } from "../../../contracts/message-citation.js";
import type { StoreMessage } from "../../../contracts/store-message.js";
import { toolClosesTurn } from "../../../tools/tool-effects.js";
import { trimTrailing } from "../../../utils/char-trim.js";
import { mapOutsideCode, mapProse } from "../../../utils/markdown-code-segments.js";
import { isUnspacedScriptWord } from "../../../utils/text-segmentation.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { harnessBlockRenderings } from "../harness-blocks.js";
import { answerCitationBase, answerSourceList } from "./attachment-citations.js";

/** A link whose destination was written twice. */
const DOUBLED_RE = /(\[\d{1,2}\]\(<([^<>\n]+)>\))\((?:<\2>|\2)\)/g;
/** A source number glued to its address: `2(https://…)`. */
const GLUED_RE = /(?<![\p{L}\p{N}_[])(\d{1,2})\((https?:\/\/[^)\s]+)\)(?=\s|[,.;:!?)]|$)/gu;
/** A marker, with the code point before it in the first group. */
const MARKER_RE = /(?<=(^|[\s\S]))\[(S?)([1-9]\d?)\](?!\()/gu;
/** An address with the parenthesis directly before and after it, if any. */
const BARE_URL_RE = /(\()?(https?:\/\/[^\s\])<>]+)(\))?/gi;
/** Punctuation that may end a sentence or emphasis right after an address. */
const URL_TAIL_CHARS = `.,;:!?'"*_~…。、，！？；：｡`;
const DEFINED_RE = /^ {0,3}\[(\d{1,2})\]:/gm;

/** One address however it is spelled; only a trailing slash and the host's case do not count. */
function urlKey(raw: string): string {
  try {
    const url = new URL(raw.trim());
    url.pathname = url.pathname.replace(/\/$/, "");
    return url.href;
  } catch (error) {
    noteSuppressedError("citation-marker-links.urlKey", error, "probe");
    return raw.trim();
  }
}

/** `[n](<url>)`; a character that would end the destination is percent-encoded. */
function link(number: number, sources: readonly MessageCitation[]): string {
  const url = sources[number - 1]!.url.replace(/[<>\s]/g, (char) => encodeURIComponent(char));
  return `[${number}](<${url}>)`;
}

/**
 * The source a marker names. `[Sn]` is a label once any source carries one;
 * without labels it is the number, like a plain `[n]`.
 */
function markedNumber(
  prefix: string,
  digits: string,
  sources: readonly MessageCitation[]
): number | undefined {
  if (prefix && sources.some((source) => source.label)) {
    const found = sources.findLastIndex((source) => source.label?.toUpperCase() === `S${digits}`);
    return found < 0 ? undefined : found + 1;
  }
  const number = Number(digits);
  return number <= sources.length ? number : undefined;
}

/** `x[1]` and `[[1]]` are no citations; unspaced scripts put no space before a real one. */
function isGlued(before: string): boolean {
  if (before === "[" || before === "_") return true;
  return /[\p{L}\p{N}]/u.test(before) && !isUnspacedScriptWord(before);
}

function linkMarkers(
  part: string,
  sources: readonly MessageCitation[],
  defined: ReadonlySet<string>
): string {
  return part.replace(MARKER_RE, (marker, before: string, prefix: string, digits: string) => {
    if (defined.has(digits) || isGlued(before)) return marker;
    const number = markedNumber(prefix, digits, sources);
    return number === undefined ? marker : link(number, sources);
  });
}

/** A source's own address becomes its numbered link; parentheses around it go. */
function linkBareUrls(part: string, sources: readonly MessageCitation[]): string {
  const keys = sources.map((source) => urlKey(source.url));
  return part.replace(
    BARE_URL_RE,
    (
      found,
      open: string | undefined,
      url: string,
      close: string | undefined,
      at: number,
      whole: string
    ) => {
      // Inside `<…>`, or the destination of a link too broken to be read as one.
      if (whole[at - 1] === (open ? "]" : "<")) return found;
      const exact = keys.indexOf(urlKey(url)) + 1;
      const stem = exact ? url : trimTrailing(url, URL_TAIL_CHARS);
      const tail = url.replace(stem, "");
      const number = exact || keys.indexOf(urlKey(stem)) + 1;
      if (number === 0) return found;
      const linked = `${link(number, sources)}${tail}`;
      if (!open || !close || tail) return `${open ?? ""}${linked}${close ?? ""}`;
      return at === 0 || /\s/.test(whole[at - 1]!) ? linked : ` ${linked}`;
    }
  );
}

function repairGlued(part: string, sources: readonly MessageCitation[]): string {
  return part.replace(GLUED_RE, (glued, digits: string, url: string) => {
    const source = sources[Number(digits) - 1];
    return source && urlKey(source.url) === urlKey(url) ? link(Number(digits), sources) : glued;
  });
}

/**
 * `text` with its citation markers and source addresses linked. `sources` is the
 * list the answer's numbers index; `verbatim` are passages that keep their exact
 * words (harness blocks the wire finds by them). Only running prose changes, and
 * running it on linked text changes nothing.
 */
export function linkCitationMarkers(
  text: string,
  sources: readonly MessageCitation[],
  verbatim: readonly string[] = []
): string {
  const [kept, ...rest] = verbatim;
  if (kept !== undefined) {
    return text
      .split(kept)
      .map((part) => linkCitationMarkers(part, sources, rest))
      .join(kept);
  }
  if (sources.length === 0 || !/\[S?\d|https?:/i.test(text)) return text;
  const defined = new Set([...text.matchAll(DEFINED_RE)].map((match) => match[1]!));
  const repaired = mapOutsideCode(text, (part) => part.replace(DOUBLED_RE, "$1"));
  return mapProse(repaired, (prose) =>
    linkBareUrls(linkMarkers(repairGlued(prose, sources), sources, defined), sources)
  );
}

/**
 * Stored answers with unlinked markers get their links, the authored text moving
 * to `modelText`. Returns the input array when nothing changes.
 */
export function linkStoredAnswers(messages: StoreMessage[]): StoreMessage[] {
  let next: StoreMessage[] | undefined;
  let turnStart = 0;
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (message.role === "user") turnStart = i + 1;
    if (message.role !== "assistant" || !message.text.trim()) continue;
    const own = message.citations ?? [];
    // Narration before more work carries only its own sources; its numbers are turn-wide.
    const narration = message.toolCalls?.some((call) => !toolClosesTurn(call.function.name));
    const sources = narration
      ? answerSourceList(answerCitationBase(messages.slice(turnStart, i), message.text), own)
      : own;
    const text = linkCitationMarkers(
      message.text,
      sources,
      harnessBlockRenderings(message.harnessBlocks)
    );
    if (text === message.text) continue;
    next ??= [...messages];
    next[i] = { ...message, text, modelText: message.modelText ?? message.text };
  }
  return next ?? messages;
}
