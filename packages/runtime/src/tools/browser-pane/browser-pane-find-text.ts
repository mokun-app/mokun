/**
 * The searchable text of a document and the way back from a hit to the text
 * nodes it lies in. The page hands over its text nodes in reading order; a
 * run of nodes in one block is one string, so a phrase split by inline markup
 * is found, and a block boundary is a line break no query matches across.
 */

import { foldForMatch, foldForMatchWithMap } from "../../utils/text-segmentation.js";

/** One text node as the page reports it. */
export interface FindSegment {
  text: string;
  /** Runs of space, tab and line feed render as one space (the node's `white-space`). */
  collapse: boolean;
  /** A block boundary lies between the previous node and this one. */
  breakBefore: boolean;
}

/** A stretch of one text node: [segment index, start, end) in the node's own text. */
export type FindPiece = readonly [number, number, number];

/** What CSS collapses: not the no-break space, not other Unicode spaces. */
const COLLAPSIBLE = new Set([" ", "\t", "\n", "\r", "\f"]);
const BREAK = "\n";

interface Joined {
  text: string;
  /** Joined index where each segment starts, ascending. */
  starts: number[];
  /** Per segment: raw index of every joined character, or none when joined 1:1 from the segment's raw start. */
  maps: Array<Uint32Array | undefined>;
  /** Segment index of each entry in `starts`; -1 is a block separator. */
  owners: number[];
}

/** `segments` as one string with a block separator between blocks and collapsed white space. */
export function joinSegments(segments: readonly FindSegment[]): Joined {
  const parts: string[] = [];
  const joined: Joined = { text: "", starts: [], maps: [], owners: [] };
  let length = 0;
  let last = "";
  const push = (owner: number, text: string, map: Uint32Array | undefined): void => {
    if (!text) return;
    joined.starts.push(length);
    joined.owners.push(owner);
    joined.maps.push(map);
    parts.push(text);
    length += text.length;
    last = text[text.length - 1]!;
  };
  for (const [index, segment] of segments.entries()) {
    if (segment.breakBefore && length > 0 && last !== BREAK) push(-1, BREAK, undefined);
    if (!segment.collapse) {
      push(index, segment.text, undefined);
      continue;
    }
    const kept: string[] = [];
    const rawAt: number[] = [];
    let previous = last;
    for (let at = 0; at < segment.text.length; at += 1) {
      const char = segment.text[at]!;
      if (COLLAPSIBLE.has(char)) {
        if (previous === " " || previous === BREAK || previous === "") continue;
        kept.push(" ");
        previous = " ";
      } else {
        kept.push(char);
        previous = char;
      }
      rawAt.push(at);
    }
    const text = kept.join("");
    const identity = text.length === segment.text.length && rawAt.every((raw, i) => raw === i);
    push(index, text, identity ? undefined : Uint32Array.from(rawAt));
  }
  joined.text = parts.join("");
  return joined;
}

/** Joined index `at` as (segment, index in that segment's text); undefined on a separator. */
function locate(joined: Joined, at: number): [number, number] | undefined {
  let low = 0;
  let high = joined.starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (joined.starts[mid]! <= at) low = mid;
    else high = mid - 1;
  }
  const owner = joined.owners[low]!;
  if (owner < 0) return undefined;
  const within = at - joined.starts[low]!;
  return [owner, joined.maps[low]?.[within] ?? within];
}

/** The pieces of the joined range [start, end) in text nodes; separators carry no piece. */
function piecesOf(joined: Joined, start: number, end: number): FindPiece[] {
  const pieces: FindPiece[] = [];
  let open: [number, number, number] | undefined;
  for (let at = start; at < end; at += 1) {
    const place = locate(joined, at);
    if (!place) {
      open = undefined;
      continue;
    }
    if (open && open[0] === place[0] && open[2] === place[1]) {
      open[2] = place[1] + 1;
    } else {
      open = [place[0], place[1], place[1] + 1];
      pieces.push(open);
    }
  }
  return pieces;
}

/** Every non-overlapping hit of `query` in `segments`, in reading order, as the pieces it covers. */
export function findHits(
  segments: readonly FindSegment[],
  query: string,
  limit: number
): FindPiece[][] {
  const needle = foldForMatch(query.trim());
  if (!needle || limit <= 0) return [];
  const joined = joinSegments(segments);
  const { folded, rawAt } = foldForMatchWithMap(joined.text);
  const hits: FindPiece[][] = [];
  for (let at = folded.indexOf(needle); at >= 0 && hits.length < limit; ) {
    const end = at + needle.length;
    // A hit ending inside a folded grapheme (`ss` of ß) still covers the whole grapheme.
    let after = end;
    while (after < folded.length && rawAt[after] === rawAt[end - 1]) after += 1;
    const pieces = piecesOf(joined, rawAt[at]!, rawAt[after]!);
    if (pieces.length > 0) hits.push(pieces);
    at = folded.indexOf(needle, end);
  }
  return hits;
}
