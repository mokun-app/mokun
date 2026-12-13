import { resolvePartPath } from "../../tools/document/zip-read.js";
import { rels } from "../../tools/office-edit/pptx-template-master.js";
import { cssColor } from "./colors.js";
import { resolveMedia, type PartScope, type RenderEnv, type ResolvedMedia } from "./env.js";
import { readStroke } from "./fill.js";
import { boxOf, placement, transformCss, type Mapper } from "./frame.js";
import { adjustOf, roundRectRadius } from "./geometry-preset.js";
import { phOf, resolveXfrm } from "./placeholders.js";
import { FRACTION_UNIT, pxText, type Box } from "./units.js";
import {
  EMPTY,
  at,
  attr,
  boolAttr,
  childElements,
  firstChild,
  localName,
  numAttr,
  type XmlElement
} from "./xml.js";
import { escapeAttr, slotAttribute } from "./html.js";

/**
 * A `p:pic` as an `<img>` of the design system's copy of its media part (the
 * SVG when the picture carries one), a crop as a clipped, oversized image; a
 * monochrome icon as an empty box that shows its file through a mask in the
 * `color` the placement paints it in (an `<img>` would show `currentColor`
 * black), an `icon` slot whose value is the file; a
 * picture whose file the caller keeps out of the design system is an empty
 * image slot at its box — sample photos are example content, never reused.
 * A picture that sat in a picture placeholder (or in a body / content one)
 * declares it, `data-ph="pic"` and its `data-ph-idx`, which the editable export
 * writes back as the layout's picture placeholder.
 */

/** The placeholder types a picture can sit in. */
const PICTURE_HOLDERS = new Set(["pic", "obj", "body"]);

/** The attributes that declare the placeholder a picture sat in; none for a free picture. */
function placeholderMarks(pic: XmlElement): string {
  const ph = phOf(pic);
  if (!ph || !PICTURE_HOLDERS.has(ph.type)) return "";
  return ` data-ph="pic"${ph.idx > 0 ? ` data-ph-idx="${ph.idx}"` : ""}`;
}

/** The media parts a picture names, the SVG alternative first. */
function mediaParts(blip: XmlElement | undefined, env: RenderEnv, part: string): string[] {
  const relationships = rels(env.pkg, part);
  const ids = [...descendants(blip, "svgBlip"), ...(blip ? [blip] : [])].flatMap((element) => {
    const id = attr(element, "embed");
    return id ? [id] : [];
  });
  return ids.flatMap((id) => {
    const rel = relationships.find((entry) => entry.id === id);
    return rel && !rel.external ? [resolvePartPath(part, rel.target)] : [];
  });
}

function descendants(element: XmlElement | undefined, name: string): XmlElement[] {
  if (!element) return [];
  return childElements(element).flatMap((child) =>
    localName(child.name) === name ? [child] : descendants(child, name)
  );
}

/** Crop edges of `a:srcRect` as fractions of the image. */
function cropOf(
  blipFill: XmlElement | undefined
): { l: number; t: number; r: number; b: number } | undefined {
  const rect = at(blipFill, "srcRect");
  if (!rect) return undefined;
  const edge = (name: string) => (numAttr(rect, name) ?? 0) / FRACTION_UNIT;
  const crop = { l: edge("l"), t: edge("t"), r: edge("r"), b: edge("b") };
  return Object.values(crop).some((value) => value !== 0) &&
    crop.l + crop.r < 1 &&
    crop.t + crop.b < 1
    ? crop
    : undefined;
}

/** `border-radius` and `border` of the picture's outline and crop shape. */
function frameDeclarations(
  spPr: XmlElement | undefined,
  box: { w: number; h: number },
  env: RenderEnv,
  part: PartScope
): string[] {
  const prstGeom = firstChild(spPr ?? EMPTY, "prstGeom");
  const prst = attr(prstGeom ?? EMPTY, "prst");
  const out: string[] = [];
  if (prst === "ellipse") out.push("border-radius:50%");
  else if (prst === "roundRect")
    out.push(`border-radius:${pxText(roundRectRadius(box.w, box.h, adjustOf(prstGeom)))}`);
  const stroke = readStroke(firstChild(spPr ?? EMPTY, "ln"), part.colors);
  if (stroke?.paint.kind === "solid")
    out.push(
      `border:${pxText(stroke.width * env.k)} solid ${cssColor(stroke.paint.color, env.tokens)}`
    );
  return out;
}

/** A monochrome icon: an empty box that is the icon's file seen through a mask, in the box's `color`. */
function iconBox(
  icon: NonNullable<ResolvedMedia["icon"]>,
  file: string,
  alt: string,
  marks: string,
  declarations: string[],
  env: RenderEnv,
  part: PartScope
): string {
  const color = icon.color ? [`color:${cssColor({ hex: icon.color, alpha: 1 }, env.tokens)}`] : [];
  const label = alt ? `role="img" aria-label="${alt}"` : 'aria-hidden="true"';
  const mask = `url(${escapeAttr(file)}) center/contain no-repeat`;
  const paint = ["background:currentColor", `-webkit-mask:${mask}`, `mask:${mask}`];
  const slot = slotAttribute(env, part, "icon");
  return `<div data-icon="${escapeAttr(icon.name)}"${slot} ${label}${marks} style="${[...declarations, ...color, ...paint].join(";")}"></div>`;
}

/** A frame the export reads no content from (a graphic or chart it cannot carry) as an empty image slot at its box; `name` is already escaped. */
export function frameSlot(name: string, box: Box, env: RenderEnv, part: PartScope): string {
  return `<div data-image-slot${slotAttribute(env, part, "img")} role="img" aria-label="${name}" data-name="${name}"${part.chrome ? " data-layout-part" : ""} style="${placement(box).join(";")}"></div>`;
}

/** The markup of a picture. */
export function renderPicture(
  pic: XmlElement,
  mapper: Mapper,
  env: RenderEnv,
  part: PartScope
): string {
  const cNvPr = at(pic, "nvPicPr/cNvPr");
  if (boolAttr(cNvPr, "hidden")) return "";
  if (phOf(pic) && part.chrome) return "";
  const spPr = firstChild(pic, "spPr");
  const xfrm = resolveXfrm(pic, env, part.chrome);
  if (!xfrm) return "";
  const box = boxOf(mapper, xfrm);
  const blipFill = firstChild(pic, "blipFill");
  const blip = blipFill ? firstChild(blipFill, "blip") : undefined;
  const media = mediaParts(blip, env, part.part)
    .map((candidate) => resolveMedia(env.context, candidate))
    .find((resolved) => resolved !== undefined);
  const name = escapeAttr(attr(cNvPr ?? EMPTY, "name") ?? "");
  const alt = escapeAttr(attr(cNvPr ?? EMPTY, "descr") ?? "");
  const marks = ` data-name="${name}"${placeholderMarks(pic)}${part.chrome ? " data-layout-part" : ""}`;
  const transform = transformCss(xfrm, true);
  const frame = frameDeclarations(spPr, box, env, part);
  const outer = [...placement(box), ...frame, ...(transform ? [transform] : [])];
  if (!media) {
    return `<div data-image-slot${slotAttribute(env, part, "img")} role="img" aria-label="${alt}"${marks} style="${[...outer, "box-sizing:border-box"].join(";")}"></div>`;
  }
  const crop = cropOf(blipFill);
  const url = escapeAttr(media.path);
  if (!crop) {
    // A mask clips its own box's border and corners, so a framed icon sits inside its frame.
    if (media.icon && frame.length > 0) {
      const icon = iconBox(
        media.icon,
        media.path,
        alt,
        "",
        ["position:absolute", "inset:0"],
        env,
        part
      );
      return `<div${marks} style="${outer.join(";")}">${icon}</div>`;
    }
    return media.icon
      ? iconBox(media.icon, media.path, alt, marks, outer, env, part)
      : `<img${slotAttribute(env, part, "img")} src="${url}" alt="${alt}"${marks} style="${[...outer, "object-fit:fill"].join(";")}">`;
  }
  const width = box.w / (1 - crop.l - crop.r);
  const height = box.h / (1 - crop.t - crop.b);
  const inner = `position:absolute;left:${pxText(-crop.l * width)};top:${pxText(-crop.t * height)};width:${pxText(width)};height:${pxText(height)}`;
  const content = media.icon
    ? iconBox(media.icon, media.path, alt, "", inner.split(";"), env, part)
    : `<img${slotAttribute(env, part, "img")} src="${url}" alt="${alt}" style="${inner}">`;
  return `<div${marks} style="${[...outer, "overflow:hidden"].join(";")}">${content}</div>`;
}
