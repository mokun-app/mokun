import { strToU8, zipSync, type Zippable } from "fflate";

import { OoxmlPackage } from "../../../tools/office-edit/ooxml-package.js";
import {
  readTemplateStructure,
  type TemplateStructure
} from "../../design-system-office-catalog.js";

/**
 * A small PowerPoint package with real slides, built from invented content
 * ("Harbor Light Sample"): a master with text styles, layouts, slides whose
 * shapes the test writes as DrawingML, and the extra parts (charts, table
 * styles, media) they point at. Shape helpers below write the verbose XML.
 */

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export interface DeckLayout {
  name: string;
  shapes?: string;
  background?: string;
  showMasterSp?: boolean;
  clrMapOvr?: string;
}

export interface DeckSlide {
  /** 1-based layout. */
  layout: number;
  shapes: string;
  background?: string;
  showMasterSp?: boolean;
  /** `show="0"`: hidden in a slide show. */
  hidden?: boolean;
  /** Relationships of the slide: id, type name (`image`, `chart`, `hyperlink`), target. */
  rels?: Array<[string, string, string]>;
}

export interface DeckSpec {
  size?: { cx: number; cy: number };
  /** Inner XML of the presentation's `defaultTextStyle`. */
  defaultText?: string;
  masterShapes?: string;
  /** Inner XML of the `a:lstStyle` of the master's body placeholder. */
  masterBodyLst?: string;
  masterBackground?: string;
  /** Inner XML of the theme's major / minor font (`<a:latin .../>`), over the sample's own. */
  themeFonts?: { major: string; minor: string };
  /** Replaces the master's `txStyles`. */
  txStyles?: string;
  layouts: DeckLayout[];
  slides: DeckSlide[];
  /** Further parts: charts, `ppt/tableStyles.xml`, media. */
  parts?: Record<string, string | Uint8Array>;
  /** Extra relationships of the presentation part. */
  presentationRels?: Array<[string, string, string]>;
  /** Extra relationships of the master (media its shapes embed). */
  masterRels?: Array<[string, string, string]>;
  /** XML right after `p:sldSz` (`p:notesSz`, `p:embeddedFontLst`), in schema order. */
  presentationExtra?: string;
  /** Presentation sections (`p14:sectionLst`): name and the 1-based slides in it. */
  sections?: Array<{ name: string; slides: number[] }>;
}

const rels = (entries: ReadonlyArray<readonly [string, string, string]>): string =>
  `${HEAD}<Relationships xmlns="${RELS_NS}">${entries
    .map(([id, type, target]) => {
      const external = type === "hyperlink" ? ' TargetMode="External"' : "";
      return `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${external}/>`;
    })
    .join("")}</Relationships>`;

const THEME_XML = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Harbor Light"><a:themeElements><a:clrScheme name="Harbor"><a:dk1><a:srgbClr val="14202B"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="23395B"/></a:dk2><a:lt2><a:srgbClr val="EDF1F5"/></a:lt2><a:accent1><a:srgbClr val="D9480F"/></a:accent1><a:accent2><a:srgbClr val="1C7C7D"/></a:accent2><a:accent3><a:srgbClr val="F2C14E"/></a:accent3><a:accent4><a:srgbClr val="5B8E3A"/></a:accent4><a:accent5><a:srgbClr val="6C4F77"/></a:accent5><a:accent6><a:srgbClr val="3D5A80"/></a:accent6><a:hlink><a:srgbClr val="0B6FB5"/></a:hlink><a:folHlink><a:srgbClr val="6B4C9A"/></a:folHlink></a:clrScheme><a:fontScheme name="Harbor"><a:majorFont>__MAJOR__</a:majorFont><a:minorFont>__MINOR__</a:minorFont></a:fontScheme><a:fmtScheme name="Harbor"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:gradFill><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"/></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"><a:lumMod val="60000"/></a:schemeClr></a:gs></a:gsLst><a:lin ang="5400000"/></a:gradFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

const theme = (fonts: DeckSpec["themeFonts"]): string =>
  THEME_XML.replace("__MAJOR__", fonts?.major ?? '<a:latin typeface="Harbor Display"/>').replace(
    "__MINOR__",
    fonts?.minor ?? '<a:latin typeface="Harbor Text"/>'
  );

const DEFAULT_TEXT = `<a:lvl1pPr marL="0" algn="l"><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>`;

const TX_STYLES = `<p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:defRPr sz="4400" b="1"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr marL="342900" indent="-342900"><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="&#8226;"/><a:defRPr sz="2400"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr><a:lvl2pPr marL="742950" indent="-285750"><a:buChar char="&#8211;"/><a:defRPr sz="2000"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl2pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:otherStyle></p:txStyles>`;

export interface Box {
  x: number;
  y: number;
  cx: number;
  cy: number;
}

const xfrm = (box: Box, extra = ""): string =>
  `<a:xfrm${extra}><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm>`;

export interface SpOptions {
  id?: number;
  name: string;
  ph?: { type?: string; idx?: number; sz?: string };
  box?: Box;
  /** Attributes of the `a:xfrm` (`rot="..." flipH="1"`). */
  xfrmAttrs?: string;
  /** Geometry XML; default `rect`. */
  geometry?: string;
  /** `a:solidFill` / `a:gradFill` / `a:noFill` XML. */
  fill?: string;
  /** `a:ln` XML. */
  ln?: string;
  /** `p:style` XML. */
  style?: string;
  /** Raw `a:bodyPr` attributes. */
  bodyPr?: string;
  /** Inner XML of the text body's `a:lstStyle`. */
  lst?: string;
  /** Paragraph XML. */
  paragraphs?: string;
}

export const prst = (name: string, guides: Record<string, number> = {}): string =>
  `<a:prstGeom prst="${name}"><a:avLst>${Object.entries(guides)
    .map(([key, value]) => `<a:gd name="${key}" fmla="val ${value}"/>`)
    .join("")}</a:avLst></a:prstGeom>`;

export const solid = (color: string): string =>
  `<a:solidFill>${/^[0-9A-F]{6}$/i.test(color) ? `<a:srgbClr val="${color}"/>` : color}</a:solidFill>`;

export const scheme = (name: string, ops = ""): string =>
  `<a:schemeClr val="${name}">${ops}</a:schemeClr>`;

/** A paragraph of plain runs; `props` is the `a:pPr` XML, `run` the `a:rPr` attributes / children. */
export const para = (
  text: string,
  options: { pPr?: string; rPr?: string; rAttrs?: string } = {}
): string =>
  `<a:p>${options.pPr ? `<a:pPr${options.pPr.startsWith("<") ? `>${options.pPr}</a:pPr>` : ` ${options.pPr}/>`}` : ""}<a:r><a:rPr lang="en-US"${options.rAttrs ? ` ${options.rAttrs}` : ""}${options.rPr ? `>${options.rPr}</a:rPr>` : "/>"}<a:t>${text}</a:t></a:r></a:p>`;

/** A `p:sp` with optional placeholder, geometry, paint and text. */
export function sp(options: SpOptions): string {
  const ph = options.ph
    ? `<p:ph${options.ph.type ? ` type="${options.ph.type}"` : ""}${options.ph.sz ? ` sz="${options.ph.sz}"` : ""}${options.ph.idx !== undefined ? ` idx="${options.ph.idx}"` : ""}/>`
    : "";
  const geometry = options.geometry ?? (options.box ? prst("rect") : "");
  const spPr = `<p:spPr>${options.box ? xfrm(options.box, options.xfrmAttrs ? ` ${options.xfrmAttrs}` : "") : ""}${geometry}${options.fill ?? ""}${options.ln ?? ""}</p:spPr>`;
  const text =
    options.paragraphs !== undefined
      ? `<p:txBody><a:bodyPr ${options.bodyPr ?? ""}/><a:lstStyle>${options.lst ?? ""}</a:lstStyle>${options.paragraphs}</p:txBody>`
      : "";
  return `<p:sp><p:nvSpPr><p:cNvPr id="${options.id ?? 10}" name="${options.name}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr>${spPr}${options.style ?? ""}${text}</p:sp>`;
}

export const pic = (options: {
  name: string;
  embed: string;
  /** Absent: the picture has no frame of its own (a placeholder picture takes its layout's). */
  box?: Box;
  /** The placeholder the picture fills. */
  ph?: { type?: string; idx?: number; sz?: string };
  alt?: string;
  srcRect?: string;
  geometry?: string;
  svgEmbed?: string;
}): string => {
  const ph = options.ph
    ? `<p:ph${options.ph.type ? ` type="${options.ph.type}"` : ""}${options.ph.sz ? ` sz="${options.ph.sz}"` : ""}${options.ph.idx !== undefined ? ` idx="${options.ph.idx}"` : ""}/>`
    : "";
  const svg = options.svgEmbed
    ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${options.svgEmbed}"/></a:ext></a:extLst>`
    : "";
  const frame = options.box ? `${xfrm(options.box)}${options.geometry ?? prst("rect")}` : "";
  return `<p:pic><p:nvPicPr><p:cNvPr id="20" name="${options.name}" descr="${options.alt ?? ""}"/><p:cNvPicPr/><p:nvPr>${ph}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${options.embed}">${svg}</a:blip>${options.srcRect ?? ""}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${frame}</p:spPr></p:pic>`;
};

export const group = (box: Box, child: Box, shapes: string, extraAttrs = ""): string =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="30" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm${extraAttrs ? ` ${extraAttrs}` : ""}><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/><a:chOff x="${child.x}" y="${child.y}"/><a:chExt cx="${child.cx}" cy="${child.cy}"/></a:xfrm></p:grpSpPr>${shapes}</p:grpSp>`;

/** A `p:graphicFrame` holding the given `a:graphicData` XML. */
export const frame = (name: string, box: Box, uri: string, data: string): string =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="40" name="${name}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></p:xfrm><a:graphic><a:graphicData uri="${uri}">${data}</a:graphicData></a:graphic></p:graphicFrame>`;

const tree = (shapes: string): string =>
  `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree>`;

const clrMap = `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`;

const sectionList = (spec: DeckSpec): string =>
  spec.sections
    ? `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">${spec.sections
        .map(
          (section, i) =>
            `<p14:section name="${section.name}" id="{0000000${i}-0000-0000-0000-000000000000}"><p14:sldIdLst>${section.slides
              .map((n) => `<p14:sldId id="${255 + n}"/>`)
              .join("")}</p14:sldIdLst></p14:section>`
        )
        .join("")}</p14:sectionLst></p:ext></p:extLst>`
    : "";

/** The package bytes of a sample deck. */
export function buildSlideDeck(spec: DeckSpec): Uint8Array {
  const files: Record<string, string | Uint8Array> = {};
  const types: string[] = [];
  const override = (part: string, type: string) =>
    types.push(
      `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`
    );
  const size = spec.size ?? { cx: 12_192_000, cy: 6_858_000 };
  const masterTitle = sp({
    id: 2,
    name: "Master Title",
    ph: { type: "title" },
    box: { x: 609_600, y: 400_000, cx: 10_972_800, cy: 1_000_000 },
    paragraphs: '<a:p><a:endParaRPr lang="en-US"/></a:p>'
  });
  const masterBody = sp({
    id: 3,
    name: "Master Body",
    ph: { type: "body", idx: 1 },
    box: { x: 609_600, y: 1_600_000, cx: 10_972_800, cy: 4_400_000 },
    ...(spec.masterBodyLst ? { lst: spec.masterBodyLst } : {}),
    paragraphs: '<a:p><a:endParaRPr lang="en-US"/></a:p>'
  });
  files["ppt/slideMasters/slideMaster1.xml"] =
    `${HEAD}<p:sldMaster ${NS}><p:cSld>${spec.masterBackground ?? ""}${tree(masterTitle + masterBody + (spec.masterShapes ?? ""))}</p:cSld>${clrMap}<p:sldLayoutIdLst>${spec.layouts
      .map((_, i) => `<p:sldLayoutId id="${2_147_483_700 + i}" r:id="rId${i + 2}"/>`)
      .join("")}</p:sldLayoutIdLst>${spec.txStyles ?? TX_STYLES}</p:sldMaster>`;
  files["ppt/slideMasters/_rels/slideMaster1.xml.rels"] = rels([
    ["rId1", "theme", "../theme/theme1.xml"],
    ...(spec.masterRels ?? []),
    ...spec.layouts.map((_, i): [string, string, string] => [
      `rId${i + 2}`,
      "slideLayout",
      `../slideLayouts/slideLayout${i + 1}.xml`
    ])
  ]);
  files["ppt/theme/theme1.xml"] = theme(spec.themeFonts);
  override("ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster");
  override("ppt/theme/theme1.xml", "theme");
  spec.layouts.forEach((layout, i) => {
    const part = `ppt/slideLayouts/slideLayout${i + 1}.xml`;
    files[part] =
      `${HEAD}<p:sldLayout ${NS}${layout.showMasterSp === false ? ' showMasterSp="0"' : ""}><p:cSld name="${layout.name}">${layout.background ?? ""}${tree(layout.shapes ?? "")}</p:cSld>${layout.clrMapOvr ?? "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>"}</p:sldLayout>`;
    files[`ppt/slideLayouts/_rels/slideLayout${i + 1}.xml.rels`] = rels([
      ["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]
    ]);
    override(part, "presentationml.slideLayout");
  });
  const presentationRels: Array<[string, string, string]> = [
    ["rId1", "slideMaster", "slideMasters/slideMaster1.xml"],
    ...(spec.presentationRels ?? [])
  ];
  spec.slides.forEach((slide, i) => {
    const n = i + 1;
    const part = `ppt/slides/slide${n}.xml`;
    files[part] =
      `${HEAD}<p:sld ${NS}${slide.showMasterSp === false ? ' showMasterSp="0"' : ""}${slide.hidden ? ' show="0"' : ""}><p:cSld>${slide.background ?? ""}${tree(slide.shapes)}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = rels([
      ["rId1", "slideLayout", `../slideLayouts/slideLayout${slide.layout}.xml`],
      ...(slide.rels ?? [])
    ]);
    override(part, "presentationml.slide");
    presentationRels.push([`rId${100 + n}`, "slide", `slides/slide${n}.xml`]);
  });
  files["ppt/presentation.xml"] =
    `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${spec.slides
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${101 + i}"/>`)
      .join(
        ""
      )}</p:sldIdLst><p:sldSz cx="${size.cx}" cy="${size.cy}"/>${spec.presentationExtra ?? ""}<p:defaultTextStyle>${spec.defaultText ?? DEFAULT_TEXT}</p:defaultTextStyle>${sectionList(spec)}</p:presentation>`;
  files["ppt/_rels/presentation.xml.rels"] = rels(presentationRels);
  files["_rels/.rels"] = rels([["rId1", "officeDocument", "ppt/presentation.xml"]]);
  files["[Content_Types].xml"] =
    `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>${types.join("")}</Types>`;
  Object.assign(files, spec.parts ?? {});
  const zippable: Zippable = {};
  for (const [name, content] of Object.entries(files))
    zippable[name] = typeof content === "string" ? strToU8(content) : content;
  return zipSync(zippable);
}

/** A built deck opened as a package with its structure read. */
export async function openSlideDeck(
  spec: DeckSpec
): Promise<{ pkg: OoxmlPackage; structure: TemplateStructure }> {
  const pkg = await OoxmlPackage.open(buildSlideDeck(spec));
  return { pkg, structure: readTemplateStructure(pkg) };
}
