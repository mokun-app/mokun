import { strToU8, zipSync, type Zippable } from "fflate";

/**
 * A minimal PowerPoint template package built from invented content
 * ("Northwind Sample"): masters with placeholders and a color map, layouts that
 * position some placeholders and inherit the rest, one theme per master, an
 * optional logo picture on the first master.
 */

export interface SamplePlaceholder {
  /** The `ph` type; absent = ECMA-376's default (`obj`). */
  type?: string;
  idx?: number;
  name: string;
  /** EMU position; absent = inherited from the master. */
  box?: { x: number; y: number; cx: number; cy: number };
}

/** A media part a layout, master or slide embeds (`ppt/media/<file>`), under its relationship id. */
export interface SampleMedia {
  id: string;
  file: string;
  bytes: Uint8Array;
}

/** Raw DrawingML a part paints beyond its placeholders. */
export interface SamplePaint {
  /** Media the part's shapes embed by `r:embed`. */
  media?: SampleMedia[];
  /** Shapes appended to the part's shape tree (see `paintedShape`). */
  shapes?: string;
  /** A `p:bg` element. */
  background?: string;
  /** Replaces the inherited color map: `bg1` / `tx1` / `bg2` / `tx2` → theme slot. */
  clrMapOvr?: Record<string, string>;
  /** `false` hides the shapes of the master below. */
  showMasterSp?: boolean;
}

export interface SampleLayout extends SamplePaint {
  name: string;
  placeholders: SamplePlaceholder[];
}

/** A slide of the sample deck, on the n-th layout (1-based, across all masters). */
export interface SampleSlide extends SamplePaint {
  layout: number;
  /** `show="0"`: the slide is hidden in a slide show. */
  hidden?: boolean;
}

export interface SampleMaster extends SamplePaint {
  placeholders: SamplePlaceholder[];
  layouts: SampleLayout[];
  /** `bg1` / `tx1` / `bg2` / `tx2` → theme slot (default lt1 / dk1 / lt2 / dk2). */
  clrMap?: Record<string, string>;
  /** A picture on the master (named like a logo); the media file name decides the format. */
  logo?: { name: string; media: string; bytes: Uint8Array };
}

export interface SampleTemplate {
  title?: string;
  size?: { cx: number; cy: number };
  masters: SampleMaster[];
  slides?: SampleSlide[];
  /** Theme scheme slots (`accent1`, `dk2`, …) → `RRGGBB`, over the sample's own palette. */
  themeColors?: Record<string, string>;
  macro?: boolean;
}

/** A 1x1 PNG. */
export const SAMPLE_PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    "base64"
  )
);

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const RELS_NS = "http://schemas.openxmlformats.org/package/2006/relationships";
const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const shape = (placeholder: SamplePlaceholder, id: number): string => {
  const ph = `<p:ph${placeholder.type ? ` type="${placeholder.type}"` : ""}${placeholder.idx !== undefined ? ` idx="${placeholder.idx}"` : ""}/>`;
  const box = placeholder.box;
  const xfrm = box
    ? `<a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm>`
    : "";
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${placeholder.name}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${xfrm}</p:spPr><p:txBody><a:bodyPr/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`;
};

const tree = (shapes: string): string =>
  `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;

export interface PaintedShapeBox {
  x: number;
  y: number;
  cx: number;
  cy: number;
}

/** A shape (`p:sp`) with an explicit position and the given `spPr` fill / outline XML. */
export function paintedShape(name: string, box: PaintedShapeBox, paint: string, text = ""): string {
  const body = text
    ? `<p:txBody><a:bodyPr/><a:p><a:r>${text}<a:t>Sample</a:t></a:r></a:p></p:txBody>`
    : "";
  return `<p:sp><p:nvSpPr><p:cNvPr id="50" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${paint}</p:spPr>${body}</p:sp>`;
}

/** A group (`p:grpSp`) whose children live in a `chExt` coordinate space scaled into `box`. */
export function paintedGroup(
  box: PaintedShapeBox,
  child: { cx: number; cy: number },
  shapes: string
): string {
  return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="60" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/><a:chOff x="0" y="0"/><a:chExt cx="${child.cx}" cy="${child.cy}"/></a:xfrm></p:grpSpPr>${shapes}</p:grpSp>`;
}

export interface IconPictureOptions {
  name: string;
  /** Alt text; absent = none. */
  descr?: string;
  title?: string;
  box: PaintedShapeBox;
  /** Relationship id of the SVG; absent = a plain picture. */
  svgId?: string;
  /** Relationship id of the raster (the fallback of an SVG). */
  pngId: string;
  hiddenShape?: boolean;
}

const attributeText = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** A picture the way PowerPoint writes an inserted icon: a PNG blip with the SVG as its `svgBlip` extension. */
export function iconPicture(options: IconPictureOptions): string {
  const { box } = options;
  const svg = options.svgId
    ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${options.svgId}"/></a:ext></a:extLst>`
    : "";
  const optional = (key: string, value: string | undefined) =>
    value === undefined ? "" : ` ${key}="${attributeText(value)}"`;
  return `<p:pic><p:nvPicPr><p:cNvPr id="70" name="${attributeText(options.name)}"${optional("descr", options.descr)}${optional("title", options.title)}${options.hiddenShape ? ' hidden="1"' : ""}/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${options.pngId}">${svg}</a:blip></p:blipFill><p:spPr><a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm></p:spPr></p:pic>`;
}

const mediaRels = (paint: SamplePaint): Array<[string, string, string]> =>
  (paint.media ?? []).map((media) => [media.id, "image", `../media/${media.file}`]);

const rels = (entries: Array<[string, string, string]>): string =>
  `${head}<Relationships xmlns="${RELS_NS}">${entries
    .map(
      ([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`
    )
    .join("")}</Relationships>`;

const baseTheme = (n: number): string =>
  `${head}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Northwind Theme ${n}"><a:themeElements><a:clrScheme name="Northwind"><a:dk1><a:sysClr val="windowText" lastClr="101820"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F3A5F"/></a:dk2><a:lt2><a:srgbClr val="EEF2F6"/></a:lt2><a:accent1><a:srgbClr val="E4572E"/></a:accent1><a:accent2><a:srgbClr val="17BEBB"/></a:accent2><a:accent3><a:srgbClr val="FFC914"/></a:accent3><a:accent4><a:srgbClr val="76B041"/></a:accent4><a:accent5><a:srgbClr val="2E282A"/></a:accent5><a:accent6><a:srgbClr val="8D5B9E"/></a:accent6><a:hlink><a:srgbClr val="0B6FB5"/></a:hlink><a:folHlink><a:srgbClr val="6B4C9A"/></a:folHlink></a:clrScheme><a:fontScheme name="Northwind"><a:majorFont><a:latin typeface="Northwind Display"/><a:ea typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Northwind Text"/><a:ea typeface=""/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`;

const theme = (n: number, colors: Record<string, string> = {}): string =>
  Object.entries(colors).reduce(
    (xml, [slot, value]) =>
      xml.replace(
        new RegExp(`<a:${slot}>[\\s\\S]*?</a:${slot}>`),
        `<a:${slot}><a:srgbClr val="${value}"/></a:${slot}>`
      ),
    baseTheme(n)
  );

const clrMapOvr = (map: Record<string, string> | undefined): string =>
  map
    ? `<p:clrMapOvr><a:overrideClrMapping ${Object.entries(map)
        .map(([key, slot]) => `${key}="${slot}"`)
        .join(
          " "
        )} accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr>`
    : "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>";

const withBackground = (paint: SamplePaint, shapes: string): string =>
  `<p:cSld>${paint.background ?? ""}${tree(shapes).slice("<p:cSld>".length)}`;

interface PackageParts {
  files: Record<string, string | Uint8Array>;
  overrides: string[];
}

function addLayout(
  layout: SampleTemplate["masters"][number]["layouts"][number],
  { number, master }: { number: number; master: number },
  { files, overrides }: PackageParts
): void {
  const part = `ppt/slideLayouts/slideLayout${number}.xml`;
  const layoutShapes = layout.placeholders.map((ph, i) => shape(ph, i + 2)).join("");
  files[part] =
    `${head}<p:sldLayout ${NS}${layout.showMasterSp === false ? ' showMasterSp="0"' : ""}>${withBackground(layout, layoutShapes + (layout.shapes ?? ""))}${clrMapOvr(layout.clrMapOvr)}</p:sldLayout>`.replace(
      "<p:cSld>",
      `<p:cSld name="${layout.name}">`
    );
  files[`ppt/slideLayouts/_rels/slideLayout${number}.xml.rels`] = rels([
    ["rId1", "slideMaster", `../slideMasters/slideMaster${master}.xml`],
    ...mediaRels(layout)
  ]);
  for (const media of layout.media ?? []) files[`ppt/media/${media.file}`] = media.bytes;
  overrides.push(
    `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>`
  );
}

/** Adds the sample slides; returns their entries of the presentation's slide list. */
function addSlides(
  slides: NonNullable<SampleTemplate["slides"]>,
  {
    files,
    overrides,
    presentationRels
  }: PackageParts & { presentationRels: Array<[string, string, string]> }
): string[] {
  const slideIds: string[] = [];
  slides.forEach((slide, index) => {
    const n = index + 1;
    const part = `ppt/slides/slide${n}.xml`;
    files[part] =
      `${head}<p:sld ${NS}${slide.showMasterSp === false ? ' showMasterSp="0"' : ""}${slide.hidden ? ' show="0"' : ""}>${withBackground(slide, slide.shapes ?? "")}${clrMapOvr(slide.clrMapOvr)}</p:sld>`;
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = rels([
      ["rId1", "slideLayout", `../slideLayouts/slideLayout${slide.layout}.xml`],
      ...mediaRels(slide)
    ]);
    for (const media of slide.media ?? []) files[`ppt/media/${media.file}`] = media.bytes;
    overrides.push(
      `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    );
    const id = `rId${100 + n}`;
    presentationRels.push([id, "slide", `slides/slide${n}.xml`]);
    slideIds.push(`<p:sldId id="${255 + n}" r:id="${id}"/>`);
  });
  return slideIds;
}

/** The package bytes of a sample template. */
export function buildSampleTemplate(template: SampleTemplate): Uint8Array {
  const files: Record<string, string | Uint8Array> = {};
  const overrides: string[] = [];
  const presentationRels: Array<[string, string, string]> = [];
  const masterIds: string[] = [];
  let layoutNumber = 0;
  template.masters.forEach((master, index) => {
    const n = index + 1;
    const layoutRels: Array<[string, string, string]> = [];
    const layoutIds: string[] = [];
    master.layouts.forEach((layout, position) => {
      layoutNumber += 1;
      addLayout(layout, { number: layoutNumber, master: n }, { files, overrides });
      layoutRels.push([
        `rId${position + 2}`,
        "slideLayout",
        `../slideLayouts/slideLayout${layoutNumber}.xml`
      ]);
      layoutIds.push(
        `<p:sldLayoutId id="${2147483700 + layoutNumber}" r:id="rId${position + 2}"/>`
      );
    });
    const logo = master.logo;
    const picture = logo
      ? `<p:pic><p:nvPicPr><p:cNvPr id="90" name="${logo.name}" descr="Company mark"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId99"/></p:blipFill><p:spPr/></p:pic>`
      : "";
    const map = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2", ...master.clrMap };
    files[`ppt/slideMasters/slideMaster${n}.xml`] =
      `${head}<p:sldMaster ${NS}>${withBackground(master, master.placeholders.map((ph, i) => shape(ph, i + 2)).join("") + picture + (master.shapes ?? ""))}<p:clrMap bg1="${map.bg1}" tx1="${map.tx1}" bg2="${map.bg2}" tx2="${map.tx2}" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst>${layoutIds.join("")}</p:sldLayoutIdLst></p:sldMaster>`;
    files[`ppt/slideMasters/_rels/slideMaster${n}.xml.rels`] = rels([
      ["rId1", "theme", `../theme/theme${n}.xml`],
      ...layoutRels,
      ...mediaRels(master),
      ...(logo
        ? ([["rId99", "image", `../media/${logo.media}`]] as Array<[string, string, string]>)
        : [])
    ]);
    if (logo) files[`ppt/media/${logo.media}`] = logo.bytes;
    for (const media of master.media ?? []) files[`ppt/media/${media.file}`] = media.bytes;
    files[`ppt/theme/theme${n}.xml`] = theme(n, template.themeColors);
    overrides.push(
      `<Override PartName="/ppt/slideMasters/slideMaster${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>`,
      `<Override PartName="/ppt/theme/theme${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>`
    );
    presentationRels.push([`rId${n}`, "slideMaster", `slideMasters/slideMaster${n}.xml`]);
    masterIds.push(`<p:sldMasterId id="${2147483648 + n * 100}" r:id="rId${n}"/>`);
  });
  const slideIds = addSlides(template.slides ?? [], { files, overrides, presentationRels });
  const size = template.size ?? { cx: 12192000, cy: 6858000 };
  files["ppt/presentation.xml"] =
    `${head}<p:presentation ${NS}><p:sldMasterIdLst>${masterIds.join("")}</p:sldMasterIdLst>${slideIds.length > 0 ? `<p:sldIdLst>${slideIds.join("")}</p:sldIdLst>` : ""}<p:sldSz cx="${size.cx}" cy="${size.cy}"/></p:presentation>`;
  files["ppt/_rels/presentation.xml.rels"] = rels(presentationRels);
  files["_rels/.rels"] = rels([["rId1", "officeDocument", "ppt/presentation.xml"]]);
  if (template.title !== undefined) {
    files["docProps/core.xml"] =
      `${head}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${template.title}</dc:title></cp:coreProperties>`;
  }
  const main = template.macro
    ? "application/vnd.ms-powerpoint.template.macroEnabled.main+xml"
    : "application/vnd.openxmlformats-officedocument.presentationml.template.main+xml";
  files["[Content_Types].xml"] =
    `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="svg" ContentType="image/svg+xml"/><Default Extension="emf" ContentType="image/x-emf"/><Override PartName="/ppt/presentation.xml" ContentType="${main}"/>${overrides.join("")}</Types>`;
  if (template.macro) files["ppt/vbaProject.bin"] = Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0);
  const zippable: Zippable = {};
  for (const [name, content] of Object.entries(files)) {
    zippable[name] = typeof content === "string" ? strToU8(content) : content;
  }
  return zipSync(zippable);
}
