/**
 * Source-label citations — the tool half of the answer citation plane.
 *
 * Tools that hand the model a numbered source list (deep_research `[S1] Title
 * — URL`, project knowledge `source: "S1"`) number it locally, per call. The
 * clients number the answer's sources turn-wide: every tool source since the
 * user message, URL-deduped, in order. A local `[S1]` therefore pointed at
 * whichever source happened to be first in the turn — an earlier web_search
 * hit, another research run — and labels past the citation cap pointed at
 * nothing. At commit the runtime resolves each label to its URL through the
 * citation the tool emitted for it and writes the turn-wide `[n]` the clients
 * render. Numbering is decided here once; clients stay renderers.
 *
 * A model may drop the prefix and cite `[3]` for `S3`. It never sees the
 * turn-wide numbers (search results reach it unnumbered), so once a tool of
 * the turn printed a labeled list, a bare single number is that label.
 */

import type { MessageCitation } from "../../../contracts/agent-state.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

/**
 * `[S3]`, a group `[S1, S4]`, or a bare `[3]` — never a markdown link
 * (`[S1](…)`), a reference definition (`[3]: …`), or an index such as `x[3]`
 * or `[[3]]`.
 */
const LABEL_MARKER_RE =
  /\[(S\d{1,3}(?:\s*[,;]\s*S\d{1,3})*)\](?!\()|(?<![\p{L}\p{N}_[])\[(\d{1,3})\](?![(:])/gu;
/** Fenced blocks and inline code keep their text. */
const CODE_SPAN_RE = /(```[\s\S]*?```|`[^`\n]*`)/;

/** A markdown link (never an image): its text and target. */
const MARKDOWN_LINK_RE = /(?<!!)\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/gu;

/** One page however a model copies its address: no fragment, no trailing slash, host in lower case. */
function pageKey(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString().replace(/\/$/, "");
  } catch (error) {
    noteSuppressedError("source-label-citations.pageKey", error, "probe");
    return url.replace(/#.*$/, "").replace(/\/$/, "");
  }
}

/**
 * Rewrite citation markers into the turn-wide numbers of `turnCitations` (the
 * tool sources clients number for this answer): `[Sn]` labels, and inline
 * links to a page a tool of the turn returned (`[Bericht](https://…)` →
 * `Bericht [3]`) — web results carry no labels, their address is the label. A
 * label or link no tool source of the turn carries stays as written. When two
 * calls both printed `S1`, the later one wins — the answer is written right
 * after the newest list.
 */
export function resolveSourceLabelMarkers(
  text: string,
  turnCitations: readonly MessageCitation[]
): string {
  if (!text || turnCitations.length === 0 || !/\[S?\d|\]\(https?:/.test(text)) return text;
  const urlByLabel = new Map<string, string>();
  const numberByUrl = new Map<string, number>();
  const numberByPage = new Map<string, number>();
  for (const citation of turnCitations) {
    if (citation.label) urlByLabel.set(citation.label.toUpperCase(), citation.url);
    const number = numberByUrl.get(citation.url) ?? numberByUrl.size + 1;
    numberByUrl.set(citation.url, number);
    const key = pageKey(citation.url);
    if (!numberByPage.has(key)) numberByPage.set(key, number);
  }

  const rewriteLabels = (part: string): string =>
    part.replace(LABEL_MARKER_RE, (marker, group: string | undefined, bare: string | undefined) => {
      const labels = group ? group.split(/\s*[,;]\s*/) : [`S${bare}`];
      const numbers: number[] = [];
      for (const label of labels) {
        const url = urlByLabel.get(label.toUpperCase());
        const number = url ? numberByUrl.get(url) : undefined;
        if (number === undefined) return marker;
        if (!numbers.includes(number)) numbers.push(number);
      }
      return numbers.map((number) => `[${number}]`).join("");
    });
  const rewriteLinks = (part: string): string =>
    part.replace(MARKDOWN_LINK_RE, (link, label: string, url: string) => {
      const number = numberByPage.get(pageKey(url));
      return number === undefined ? link : `${label} [${number}]`;
    });
  const rewrite = (part: string): string =>
    rewriteLinks(urlByLabel.size > 0 ? rewriteLabels(part) : part);

  return text
    .split(CODE_SPAN_RE)
    .map((part, index) => (index % 2 === 0 ? rewrite(part) : part))
    .join("");
}

const EXPLICIT_LABEL_RE = /\[(S\d{1,3}(?:\s*[,;]\s*S\d{1,3})*)\](?!\()/gu;

/**
 * Earlier sources of the same request that an answer's explicit `[Sn]` labels
 * name although no pending source carries them: a note written after an answer
 * the user already sees (a figure explained, a claim corrected) cites the
 * research above it. Each label resolves to the newest earlier source with it;
 * sources already pending are not repeated. In order of first citation.
 */
export function carriedLabelCitations(
  text: string,
  pending: readonly MessageCitation[],
  earlier: readonly MessageCitation[]
): MessageCitation[] {
  const pendingLabels = new Set(pending.flatMap((c) => (c.label ? [c.label.toUpperCase()] : [])));
  const pendingUrls = new Set(pending.map((c) => c.url));
  const carried: MessageCitation[] = [];
  for (const part of text.split(CODE_SPAN_RE).filter((_, index) => index % 2 === 0)) {
    for (const match of part.matchAll(EXPLICIT_LABEL_RE)) {
      for (const label of match[1]!.split(/\s*[,;]\s*/)) {
        const key = label.toUpperCase();
        if (pendingLabels.has(key)) continue;
        const source = earlier.findLast((c) => c.label?.toUpperCase() === key);
        if (!source || pendingUrls.has(source.url)) continue;
        if (!carried.some((c) => c.url === source.url)) carried.push(source);
      }
    }
  }
  return carried;
}
