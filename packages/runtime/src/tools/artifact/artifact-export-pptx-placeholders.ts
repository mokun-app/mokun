/**
 * Placeholders of an editable deck. An element that declares `data-ph` (and
 * `data-ph-idx` where a layout has several of a type) is read into one text box
 * by the text script (`deck-slide-text-script.ts`); here that box becomes the
 * placeholder of the slide's layout: the written shape keeps its own text,
 * position and run formatting and gains `<p:ph>`, so PowerPoint knows the
 * slide's title, footer, date and number. A slide number turns into a
 * `slidenum` field. On a template the layout's index is taken where the page
 * gave none (`office-edit/pptx-slide-placeholders.ts`).
 *
 * A picture placeholder (`data-ph="pic"`, `data-ph-idx`) is written the same
 * way over a picture (`<p:pic>` keeps its image, crop and frame and gains
 * `<p:ph>`) or, with no picture in it, as an empty placeholder frame, which
 * PowerPoint shows as "insert picture". A slide on no layout of a template has
 * no placeholder to fill: `settlePictures` hands its picture placeholders back
 * as plain pictures and drops the empty frames; against a layout the same is
 * decided by the layout's own placeholders (`office-edit/pptx-slide-placeholders.ts`).
 */

import { partPlaceholder, type SlidePart } from "./artifact-export-pptx-layers.js";
import { slideNumberField } from "../office-edit/pptx-slide-placeholders.js";

/** The placeholder types (ECMA-376 `ST_PlaceholderType`) that hold text. */
const TEXT_TYPES = new Set([
  "title",
  "ctrTitle",
  "subTitle",
  "body",
  "obj",
  "dt",
  "ftr",
  "sldNum",
  "hdr"
]);

export interface PlaceholderPatch {
  /** The shape's name in the selection pane. */
  name: string;
  type: string;
  idx?: number;
  /** What the shape is: a text box (default), a picture, or an empty frame that waits for one. */
  holds?: "picture" | "frame";
}

const PICTURE_TYPE = "pic";

/**
 * The slide's parts, their picture placeholders settled. Off a layout there is
 * nothing to fill: a picture placeholder is a plain picture and an empty one is
 * gone. On one, a placeholder naming an index a picture before it named stays
 * plain too (an empty one goes); which layout placeholder the rest fill is
 * decided against the layout (`office-edit/pptx-slide-placeholders.ts`).
 */
export function settlePictures(parts: readonly SlidePart[], onLayout: boolean): SlidePart[] {
  const named = new Set<number>();
  return parts.flatMap((part) => {
    if (!("layer" in part) || !part.layer.ph) return [part];
    const { idx } = part.layer.ph;
    const repeat = onLayout && idx !== undefined && named.has(idx);
    if (onLayout && idx !== undefined) named.add(idx);
    if (onLayout && !repeat) return [part];
    if (part.layer.empty) return [];
    const { ph: _ph, ...layer } = part.layer;
    return [{ layer }];
  });
}

/** Per placeholder box of a slide, the shape it becomes; the first of a type and index wins, a repeat stays a text box. */
export function placeholderPatches(
  parts: readonly SlidePart[],
  names: readonly string[]
): PlaceholderPatch[] {
  const taken = new Set<string>();
  return parts.flatMap((part, at) => {
    const ph = partPlaceholder(part);
    if (!ph) return [];
    const patch = {
      name: names[at]!,
      type: ph.type,
      ...(ph.idx === undefined ? {} : { idx: ph.idx })
    };
    if ("layer" in part) {
      return ph.type === PICTURE_TYPE
        ? [{ ...patch, holds: part.layer.empty ? ("frame" as const) : ("picture" as const) }]
        : [];
    }
    const key = `${ph.type}:${ph.idx ?? 0}`;
    if (!TEXT_TYPES.has(ph.type) || taken.has(key)) return [];
    taken.add(key);
    return [patch];
  });
}

const RUN = /<a:r>(<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>)<a:t>([^<]*)<\/a:t><\/a:r>/g;

/** The shape's text with its slide number as a `slidenum` field: the number inside a run, else the whole text. */
function withSlideNumberField(shapeXml: string, number: number): string {
  const token = new RegExp(`(?<!\\d)${number}(?!\\d)`);
  const runs = [...shapeXml.matchAll(RUN)];
  const found = runs.findIndex((match) => token.test(match[2]!));
  const target = Math.max(0, found);
  if (runs.length === 0) return shapeXml;
  const [, properties = "", text = ""] = runs[target]!;
  const run = (piece: string): string =>
    piece === "" ? "" : `<a:r>${properties}<a:t>${piece}</a:t></a:r>`;
  const at = found < 0 ? null : token.exec(text);
  const field = slideNumberField(properties, String(number));
  const replaced = at
    ? run(text.slice(0, at.index)) + field + run(text.slice(at.index + at[0].length))
    : field;
  let index = -1;
  return shapeXml.replace(RUN, (match) => {
    index += 1;
    if (index === target) return replaced;
    return at ? match : "";
  });
}

const ELEMENT = /<p:(sp|pic)>[\s\S]*?<\/p:\1>/g;
const NAME = /<p:cNvPr id="\d+" name="([^"]*)"/;

const placeholderTag = (patch: PlaceholderPatch): string =>
  `<p:ph${patch.type === "obj" ? "" : ` type="${patch.type}"`}` +
  `${patch.idx === undefined ? "" : ` idx="${patch.idx}"`}/>`;

/** A picture that fills a placeholder: the same `<p:pic>` with the placeholder in its non-visual properties. */
const pictureShape = (shape: string, patch: PlaceholderPatch): string =>
  shape.replace(/<p:nvPr(?:><\/p:nvPr>|\/>)/, `<p:nvPr>${placeholderTag(patch)}</p:nvPr>`);

/** An empty placeholder at the frame of the shape written for it: no paint of its own, the layout's look shows. */
function frameShape(shape: string, patch: PlaceholderPatch): string {
  const head = /^<p:sp><p:nvSpPr>(<p:cNvPr id="\d+" name="[^"]*")/.exec(shape)?.[1];
  const frame = /<a:xfrm\b[\s\S]*?<\/a:xfrm>/.exec(shape)?.[0];
  if (!head || !frame) return shape;
  return (
    `<p:sp><p:nvSpPr>${head}/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>` +
    `<p:nvPr>${placeholderTag(patch)}</p:nvPr></p:nvSpPr><p:spPr>${frame}</p:spPr>` +
    `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`
  );
}

/** A text box that fills a placeholder; a slide number becomes a field. */
function textShape(shape: string, patch: PlaceholderPatch, slideNumber: number): string {
  const pattern =
    /^(<p:sp><p:nvSpPr><p:cNvPr id="\d+" name="[^"]*"><\/p:cNvPr>)<p:cNvSpPr\/><p:nvPr><\/p:nvPr>(<\/p:nvSpPr>[\s\S]*)$/;
  return shape.replace(
    pattern,
    (_match, head: string, tail: string) =>
      `${head}<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr>${placeholderTag(patch)}</p:nvPr>${
        patch.type === "sldNum" ? withSlideNumberField(tail, slideNumber) : tail
      }`
  );
}

/** The slide XML with each named shape written as its placeholder; a shape the export did not write as expected stays as it is. */
export function applyPlaceholderPatches(
  xml: string,
  patches: readonly PlaceholderPatch[],
  slideNumber: number
): string {
  const byName = new Map(patches.map((patch) => [patch.name, patch]));
  return xml.replace(ELEMENT, (shape: string) => {
    const patch = byName.get(NAME.exec(shape)?.[1] ?? "");
    if (!patch) return shape;
    if (patch.holds === "picture") return pictureShape(shape, patch);
    if (patch.holds === "frame") return frameShape(shape, patch);
    return textShape(shape, patch, slideNumber);
  });
}
