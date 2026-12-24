/**
 * What a layer's picture or shape needs beyond what pptxgenjs writes: the crop
 * and the corner geometry of an original image, the svg of a vector layer
 * beside its png, the outline of a native shape, and the description. pptxgenjs has no rounded-corner picture, writes a
 * crop only from integer-percent sizing, writes the png fallback of an svg
 * only in a browser (in Node it is a placeholder) and describes an unlabelled
 * picture with its file name, so the slide and layout parts are patched after
 * the deck is written: a picture is found by its name in the selection pane.
 */

import { createHash } from "node:crypto";

import { strFromU8, strToU8 } from "fflate";

import { escapeXml } from "../../utils/xml-lite.js";
import { xmlSafeText } from "./artifact-export-pptx.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import { CROP_STEPS, type Crop, type LayerSource } from "./artifact-export-pptx-sources.js";
import type { DeckLayerGeometry } from "../deck/deck-slide-layer-script.js";

/** What to add to one picture of a slide or layout part. */
export interface PicturePatch {
  crop?: Crop;
  geometry?: DeckLayerGeometry;
  svg?: string;
  /** The picture's description (`descr`); empty = none. */
  descr: string;
  /** Marked "decorative" for screen readers (Office 2019+): no description and nothing to open. */
  decorative: boolean;
  /** The part is a native shape (`<p:sp>`), not a picture: its outline gets an explicit join. */
  shape?: boolean;
}

/** Patches by `<scope>|<picture name>`; the scope is `slide:<number>` or `layout:<layout name>`. */
export type PicturePatches = Map<string, PicturePatch>;

const SVG_IMAGE_RELATIONSHIP =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image";
const SVG_BLIP_EXTENSION =
  '<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}">' +
  '<asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="__RID__"/>' +
  "</a:ext></a:extLst>";

/**
 * Office 2019+ "Mark as decorative": an extension of the picture's non-visual
 * properties that tells screen readers to skip it (the extension URI and the
 * `adec` namespace are the ones PowerPoint itself reads and writes).
 */
const DECORATIVE_EXTENSION =
  '<a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}">' +
  '<adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/>' +
  "</a:ext></a:extLst>";

const digest = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex");

/** The source-bound part of a layer's patch: what the embedded original needs, none when the picture is plain. */
function sourcePatch(
  source: LayerSource | undefined
): Pick<PicturePatch, "crop" | "geometry" | "svg"> | undefined {
  if (source?.kind === "svg") return { svg: source.svg };
  if (source?.kind !== "raster") return undefined;
  const { crop, geometry } = source;
  const cropped = crop.l > 0 || crop.t > 0 || crop.r > 0 || crop.b > 0;
  return cropped || geometry.kind !== "rect"
    ? { ...(cropped ? { crop } : {}), ...(geometry.kind === "rect" ? {} : { geometry }) }
    : undefined;
}

/** Notes what the picture named `name` in `scope` needs patched: its description and what its source asks for. */
export function notePicturePatch(
  patches: PicturePatches,
  scope: string,
  name: string,
  layer: SlideLayer
): void {
  const descr = layer.alt ?? "";
  patches.set(`${scope}|${name}`, {
    ...sourcePatch(layer.source),
    ...(layer.shape ? { shape: true } : {}),
    descr,
    decorative: layer.decorative === true && descr === "" && !layer.link
  });
}

/**
 * Identity of what a layer embeds, for telling repeated parts apart: the
 * original file with its crop and geometry, the svg text, the shape, or the capture.
 */
export function layerEmbedIdentity(layer: SlideLayer): string {
  if (layer.shape) return `shape:${JSON.stringify(layer.shape)}`;
  const source = layer.source;
  if (source?.kind === "raster") {
    const { crop, geometry, transparency } = source;
    return `raster:${digest(source.bytes)}:${Object.values(crop).join(",")}:${JSON.stringify(geometry)}:${transparency}`;
  }
  if (source?.kind === "svg") return `svg:${digest(source.svg)}:${source.transparency}`;
  return `png:${digest(layer.image)}`;
}

const amount = (fraction: number): string => String(Math.round(fraction * CROP_STEPS));

function srcRect(crop: Crop): string {
  const sides = [
    ["l", crop.l],
    ["t", crop.t],
    ["r", crop.r],
    ["b", crop.b]
  ] as const;
  return `<a:srcRect${sides.map(([side, value]) => (value > 0 ? ` ${side}="${amount(value)}"` : "")).join("")}/>`;
}

function presetGeometry(geometry: DeckLayerGeometry): string {
  return geometry.kind === "roundRect"
    ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${geometry.adj}"/></a:avLst></a:prstGeom>`
    : `<a:prstGeom prst="${geometry.kind}"><a:avLst/></a:prstGeom>`;
}

/** The part's pictures with their patches applied; `svgRelation` stores an svg and returns its relationship id. */
function patchPictures(
  xml: string,
  patches: ReadonlyMap<string, PicturePatch>,
  svgRelation: (svg: string) => string
): string {
  return xml.replace(/<p:pic>[\s\S]*?<\/p:pic>/g, (picture) => {
    const name = /<p:cNvPr id="\d+" name="([^"]*)"/.exec(picture)?.[1];
    const patch = name === undefined ? undefined : patches.get(name);
    if (!patch) return picture;
    let out = picture.replace(
      /(<p:cNvPr id="\d+" name="[^"]*") descr="[^"]*"/,
      (_, open: string) => `${open} descr="${escapeXml(xmlSafeText(patch.descr))}"`
    );
    if (patch.decorative)
      out = out.replace("</p:cNvPr>", () => `${DECORATIVE_EXTENSION}</p:cNvPr>`);
    if (patch.svg !== undefined) {
      out = out.replace(
        "</a:blip>",
        `${SVG_BLIP_EXTENSION.replace("__RID__", svgRelation(patch.svg))}</a:blip>`
      );
    }
    if (patch.crop) {
      out = out.replace("<a:stretch>", `${srcRect(patch.crop)}<a:stretch>`);
    }
    if (patch.geometry) {
      out = out.replace(
        /<a:prstGeom prst="rect"><a:avLst\/><\/a:prstGeom>/,
        presetGeometry(patch.geometry)
      );
    }
    return out;
  });
}

/** A native shape's outline written out: no line at all, or mitred corners as CSS borders have. */
const MITRE = '<a:miter lim="800000"/>';

/** The part's native shapes with their patches applied: description, decorative mark and an explicit outline. */
function patchShapes(xml: string, patches: ReadonlyMap<string, PicturePatch>): string {
  return xml.replace(/<p:sp>[\s\S]*?<\/p:sp>/g, (shape) => {
    const name = /<p:cNvPr id="\d+" name="([^"]*)"/.exec(shape)?.[1];
    const patch = name === undefined ? undefined : patches.get(name);
    if (!patch?.shape) return shape;
    let out = shape.replace(
      /<p:cNvPr id="\d+" name="[^"]*"/,
      (open) => `${open} descr="${escapeXml(xmlSafeText(patch.descr))}"`
    );
    if (patch.decorative)
      out = out.replace("</p:cNvPr>", () => `${DECORATIVE_EXTENSION}</p:cNvPr>`);
    return out.replace(
      /<a:ln((?: [^>]*)?)>([\s\S]*?)<\/a:ln>/,
      (line, attributes: string, inner: string) =>
        inner.trim() === ""
          ? "<a:ln><a:noFill/></a:ln>"
          : `<a:ln${attributes}>${inner}${MITRE}</a:ln>`
    );
  });
}

/** `rels` with one more image relationship to `target`; its id. */
function addRelationship(rels: string, target: string): { rels: string; id: string } {
  const next = Math.max(0, ...[...rels.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  const id = `rId${next}`;
  const relationship = `<Relationship Id="${id}" Type="${SVG_IMAGE_RELATIONSHIP}" Target="${target}"/>`;
  return { rels: rels.replace("</Relationships>", `${relationship}</Relationships>`), id };
}

/** Which patch scope a package part is, with the part that lists its relationships. */
export function partScope(path: string, xml: string): { scope: string; rels: string } | undefined {
  const slide = /^ppt\/slides\/slide(\d+)\.xml$/.exec(path);
  if (slide)
    return { scope: `slide:${slide[1]}`, rels: `ppt/slides/_rels/slide${slide[1]}.xml.rels` };
  const layout = /^ppt\/slideLayouts\/slideLayout(\d+)\.xml$/.exec(path);
  const name = layout ? /<p:cSld name="([^"]*)"/.exec(xml)?.[1] : undefined;
  return layout && name !== undefined
    ? { scope: `layout:${name}`, rels: `ppt/slideLayouts/_rels/slideLayout${layout[1]}.xml.rels` }
    : undefined;
}

/**
 * Writes the patches into the unzipped deck: crops and geometries into the
 * pictures, and each svg as a media part (once per distinct text) linked from
 * the part's relationships and from its picture's `svgBlip`.
 */
export function applyPicturePatches(
  files: Record<string, Uint8Array>,
  patches: PicturePatches
): void {
  if (patches.size === 0) return;
  for (const path of Object.keys(files)) {
    if (!/^ppt\/(?:slides\/slide|slideLayouts\/slideLayout)\d+\.xml$/.test(path)) continue;
    const xml = strFromU8(files[path]!);
    const part = partScope(path, xml);
    if (!part) continue;
    const scoped = new Map(
      [...patches].flatMap(([key, patch]) =>
        key.startsWith(`${part.scope}|`) ? [[key.slice(part.scope.length + 1), patch] as const] : []
      )
    );
    if (scoped.size === 0) continue;
    let rels = strFromU8(files[part.rels]!);
    const pictures = patchPictures(xml, scoped, (svg) => {
      const media = `ppt/media/svg-${digest(svg).slice(0, 16)}.svg`;
      files[media] = strToU8(svg);
      const added = addRelationship(rels, `../media/${media.slice("ppt/media/".length)}`);
      rels = added.rels;
      return added.id;
    });
    files[path] = strToU8(patchShapes(pictures, scoped));
    files[part.rels] = strToU8(rels);
  }
}
