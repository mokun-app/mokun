import { readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";
import { keepsGeometry, topLevelBoxes } from "./design-page-kit-boxes.js";
import {
  layoutFinding,
  layoutSuggestions,
  listSlides,
  type LayoutSuggestion
} from "./design-page-kit-layouts.js";
import { iconSized, isSvgSource } from "./design-page-kit-icon-size.js";
import { maskedPictures } from "./design-page-kit-mask-icons.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "./design-pack.js";
import {
  COMPONENT_MARK,
  componentsByLayout,
  isCodeEntry,
  readComponentIndex
} from "./design-system-components.js";
import { readIconIndex } from "./design-system-icons.js";
import { localTokenFileRef } from "./design-system-tokens.js";
import type { Box } from "./office-slide-html/units.js";
import { decodeEntities } from "../utils/html-to-markdown.js";

/**
 * Does a deck page use the design system's kit — its components and its icon
 * set — or draw its own? Structural only: slides are the elements the deck
 * stage marks `data-slide`; a slide is built from a component when it carries
 * the `data-component` mark its snippet came with and keeps the boxes of the
 * snippet's top-level elements (a mark alone is a declaration, not evidence);
 * an icon is the system's when
 * an inline svg has the drawing of one of its files (also through a `<use>` of
 * a `<symbol>` or element of the same page), an `<img>` loads one, or a CSS
 * mask names one (`design-page-kit-mask-icons.ts`).
 * Read-only evidence for the post-write report (`design-system-page-assets.ts`).
 */

/**
 * Own icons below this count are a few gaps the set does not fill, not a
 * deck that ignores it.
 * @provenance design
 */
const MIN_OWN_ICONS = 3;
/**
 * Icon files fingerprinted; a set is rarely larger (the importer keeps 1000).
 * @provenance cap
 */
const MAX_FINGERPRINTED_ICONS = 400;

/** Geometry attributes per drawing element: what stays the same when a page restyles an icon. */
const DRAWING_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  path: ["d"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  rect: ["x", "y", "width", "height", "rx"],
  line: ["x1", "y1", "x2", "y2"],
  polygon: ["points"],
  polyline: ["points"]
};

export interface DesignKit {
  /** Component ids from `components.json`. */
  componentIds: ReadonlySet<string>;
  /** Component ids per slide layout name (`components.json` `layout`). */
  layoutComponents: ReadonlyMap<string, readonly string[]>;
  /** The snippets carry the component mark; an older import's do not, and a page cannot then say which it took. */
  marked: boolean;
  iconCount: number;
  /** Icon files as a page links them (`design-system/<file>`). */
  iconRefs: ReadonlySet<string>;
  /** Drawing fingerprints of the icon files. */
  iconDrawings: ReadonlySet<string>;
  /** Boxes of a component snippet's top-level elements, read on first use; empty when the file cannot be read or places nothing. */
  snippetBoxes: (id: string) => readonly Box[];
}

/** What one slide of a deck page says it is built from, and where its top-level elements sit. */
export interface SlideClaims {
  /** `data-component` values on the slide or inside it. */
  ids: ReadonlySet<string>;
  boxes: readonly Box[];
  /** The slide's `data-layout` as the browser reads it; undefined when it declares none. */
  layout?: string;
}

export interface DeckPageFacts {
  slides: number;
  /** One entry per slide, in document order. */
  claims: SlideClaims[];
  /** `data-component` values, one per marked element. */
  marks: string[];
  /** Outermost inline svgs that draw something. */
  drawings: Array<{ key: string; small: boolean }>;
  /** `<img>` elements and mask images: the local file they show, whether it is an svg, whether it is icon-sized. */
  pictures: Array<{ ref: string | null; svg: boolean; small: boolean }>;
}

export interface KitUse {
  /** Slides that carry a component's mark and keep the geometry of its snippet. */
  componentsUsed: number;
  /** Numbers (from 1) of the slides that carry a component's mark without its geometry: declared, not built from. */
  unbuilt: number[];
  /** Slides that take no component although they declare a layout components are built on. */
  onKitLayout: LayoutSuggestion[];
  systemIcons: number;
  ownIcons: number;
}

const elementsOf = (node: HtmlElement): HtmlElement[] =>
  node.children.filter((child): child is HtmlElement => child.kind === "element");

/** Elements by `id` in document order, the first of an id wins: what a same-page `<use>` points at. */
function idIndex(root: HtmlElement): ReadonlyMap<string, HtmlElement> {
  const ids = new Map<string, HtmlElement>();
  const visit = (node: HtmlElement): void => {
    const id = node.attrs.get("id");
    if (id && !ids.has(id)) ids.set(id, node);
    for (const child of elementsOf(node)) visit(child);
  };
  visit(root);
  return ids;
}

/** The element a `<use>` points at in the same page (`href` or `xlink:href` `#id`). */
function useTarget(
  use: HtmlElement,
  ids: ReadonlyMap<string, HtmlElement>
): HtmlElement | undefined {
  const ref = (use.attrs.get("href") ?? use.attrs.get("xlink:href") ?? "").trim();
  return ref.startsWith("#") ? ids.get(ref.slice(1)) : undefined;
}

/**
 * Containers whose shapes draw only where a `<use>` places them; a sprite
 * holds its symbols in them.
 */
const DEFINITIONS: ReadonlySet<string> = new Set(["defs", "symbol"]);

/**
 * The geometry of an svg's drawing elements in source order, spacing and
 * commas normalized. A `<use>` stands for the geometry of its target, so an
 * icon drawn from a sprite's symbol has the key of that symbol's file; the
 * definitions themselves draw nothing.
 */
function drawingKey(svg: HtmlElement, ids: ReadonlyMap<string, HtmlElement>): string {
  const parts: string[] = [];
  const visit = (node: HtmlElement, trail: ReadonlySet<HtmlElement>): void => {
    const names = DRAWING_ATTRIBUTES[node.tag];
    if (names) {
      parts.push(
        names.map((name) => (node.attrs.get(name) ?? "").replace(/[\s,]+/g, " ").trim()).join(",")
      );
    }
    const target = node.tag === "use" ? useTarget(node, ids) : undefined;
    if (target && !trail.has(target)) visit(target, new Set(trail).add(target));
    for (const child of elementsOf(node)) {
      if (!DEFINITIONS.has(child.tag)) visit(child, trail);
    }
  };
  visit(svg, new Set([svg]));
  return parts.join("|");
}

/** The first same-page element an svg draws through a `<use>`. */
function firstUsed(
  svg: HtmlElement,
  ids: ReadonlyMap<string, HtmlElement>
): HtmlElement | undefined {
  for (const child of elementsOf(svg)) {
    const found =
      (child.tag === "use" ? useTarget(child, ids) : undefined) ?? firstUsed(child, ids);
    if (found) return found;
  }
  return undefined;
}

/** What a page shows of the kit, or null when it is not a deck (no `data-slide` element). */
export function readDeckPageFacts(html: string): DeckPageFacts | null {
  const facts: DeckPageFacts = { slides: 0, claims: [], marks: [], drawings: [], pictures: [] };
  const root = parseHtmlTree(html);
  const ids = idIndex(root);
  const visit = (node: HtmlElement, slide?: { ids: Set<string> }): void => {
    let here = slide;
    if (node.attrs.has("data-slide")) {
      facts.slides += 1;
      here = { ids: new Set() };
      const layout = decodeEntities(node.attrs.get("data-layout") ?? "");
      facts.claims.push({
        ids: here.ids,
        boxes: topLevelBoxes(node),
        ...(layout === "" ? {} : { layout })
      });
    }
    const mark = node.attrs.get(COMPONENT_MARK);
    if (mark) {
      facts.marks.push(mark);
      here?.ids.add(mark);
    }
    if (node.tag === "svg") {
      const key = drawingKey(node, ids);
      if (key) facts.drawings.push({ key, small: iconSized(node, firstUsed(node, ids)) });
      return;
    }
    if (node.tag === "img") {
      const src = node.attrs.get("src") ?? "";
      facts.pictures.push({
        ref: localTokenFileRef(src),
        svg: isSvgSource(src),
        small: iconSized(node)
      });
    }
    for (const child of elementsOf(node)) visit(child, here);
  };
  visit(root);
  if (facts.slides === 0) return null;
  facts.pictures.push(...maskedPictures(html, root));
  return facts;
}

function firstSvg(node: HtmlElement): HtmlElement | null {
  if (node.tag === "svg") return node;
  for (const child of elementsOf(node)) {
    const found = firstSvg(child);
    if (found) return found;
  }
  return null;
}

function iconDrawing(filesDir: string, file: string): string | null {
  try {
    const root = parseHtmlTree(readFileSync(path.join(filesDir, file), "utf8"));
    const svg = firstSvg(root);
    return svg ? drawingKey(svg, idIndex(root)) || null : null;
  } catch (error) {
    noteSuppressedError("design-page-kit-use.page-kit-use.icon", error, "best-effort");
    return null;
  }
}

function firstSlide(node: HtmlElement): HtmlElement | null {
  if (node.attrs.has("data-slide")) return node;
  for (const child of elementsOf(node)) {
    const found = firstSlide(child);
    if (found) return found;
  }
  return null;
}

function readSnippetBoxes(filesDir: string, file: string): Box[] {
  try {
    const slide = firstSlide(parseHtmlTree(readFileSync(path.join(filesDir, file), "utf8")));
    return slide ? topLevelBoxes(slide) : [];
  } catch (error) {
    noteSuppressedError("design-page-kit-use.page-kit-use.snippet-boxes", error, "best-effort");
    return [];
  }
}

function snippetsMarked(filesDir: string, html: string): boolean {
  try {
    return readFileSync(path.join(filesDir, html), "utf8").includes(`${COMPONENT_MARK}="`);
  } catch (error) {
    noteSuppressedError("design-page-kit-use.page-kit-use.snippet", error, "best-effort");
    return false;
  }
}

/**
 * The kit of a design system's files folder, or null when it has no slide
 * components and no icons. Code components are not slides: a deck takes them
 * by their mark alone (`design-page-kit-flow.ts`).
 */
export function loadDesignKit(filesDir: string): DesignKit | null {
  const components = readComponentIndex(filesDir).filter((entry) => !isCodeEntry(entry));
  const icons = readIconIndex(filesDir);
  if (components.length === 0 && icons.length === 0) return null;
  const drawings = icons
    .slice(0, MAX_FINGERPRINTED_ICONS)
    .flatMap((icon) => iconDrawing(filesDir, icon.file) ?? []);
  const files = new Map(components.map((entry) => [entry.id, entry.html]));
  const boxes = new Map<string, readonly Box[]>();
  return {
    componentIds: new Set(files.keys()),
    layoutComponents: new Map(componentsByLayout(components)),
    marked: components[0] ? snippetsMarked(filesDir, components[0].html) : false,
    iconCount: icons.length,
    iconRefs: new Set(icons.map((icon) => `${PROJECT_DESIGN_SYSTEM_DIR}/${icon.file}`)),
    iconDrawings: new Set(drawings),
    snippetBoxes: (id) => {
      const file = files.get(id);
      if (file === undefined) return [];
      let read = boxes.get(id);
      if (!read) boxes.set(id, (read = readSnippetBoxes(filesDir, file)));
      return read;
    }
  };
}

/**
 * Slides built from a component (its mark and its snippet's geometry) and
 * slides that only declare one, and the icons split into the system's and its
 * own. A kit whose snippets carry no mark is not measured for components.
 */
export function measureKitUse(facts: DeckPageFacts, kit: DesignKit): KitUse {
  const system = (ref: string | null): boolean => ref !== null && kit.iconRefs.has(ref);
  const systemIcons =
    facts.drawings.filter((drawing) => kit.iconDrawings.has(drawing.key)).length +
    facts.pictures.filter((picture) => system(picture.ref)).length;
  const ownIcons =
    facts.drawings.filter((drawing) => drawing.small && !kit.iconDrawings.has(drawing.key)).length +
    facts.pictures.filter(
      (picture) =>
        picture.svg &&
        picture.small &&
        picture.ref?.startsWith(`${PROJECT_DESIGN_SYSTEM_DIR}/`) !== true
    ).length;
  let componentsUsed = 0;
  const unbuilt: number[] = [];
  facts.claims.forEach((slide, at) => {
    const claimed = [...slide.ids].filter((id) => kit.componentIds.has(id));
    if (claimed.length === 0) return;
    const built =
      !kit.marked || claimed.some((id) => keepsGeometry(kit.snippetBoxes(id), slide.boxes));
    if (built) componentsUsed += 1;
    else unbuilt.push(at + 1);
  });
  const onKitLayout = kit.marked
    ? layoutSuggestions(
        facts.claims.map((slide) => ({ declared: slide.ids.size > 0, layout: slide.layout })),
        kit.layoutComponents
      )
    : [];
  return {
    componentsUsed,
    unbuilt,
    onKitLayout,
    systemIcons,
    ownIcons
  };
}

/** What a deck page leaves of the kit unused, one sentence each; empty when it uses it. */
export function kitUseFindings(use: KitUse, kit: DesignKit): string[] {
  const findings: string[] = [];
  if (
    kit.marked &&
    kit.componentIds.size > 0 &&
    use.componentsUsed === 0 &&
    use.unbuilt.length === 0
  ) {
    findings.push(
      `no slide is built from one of the system's ${kit.componentIds.size} components (none carries its ${COMPONENT_MARK} mark): choose the closest component for each slide, copy its snippet with its ${COMPONENT_MARK} attributes and replace only the content`
    );
  }
  if (kit.marked && use.unbuilt.length > 0) {
    findings.push(
      `slides with a component mark (${COMPONENT_MARK}) whose elements are not where that component's snippet puts them, so they are not built from it: ${listSlides(use.unbuilt)}; a mark only counts on a copied snippet, so copy the closest component's snippet and replace only the content`
    );
  }
  const onLayout = kit.marked ? layoutFinding(use.onKitLayout) : null;
  if (onLayout) findings.push(onLayout);
  if (kit.iconCount > 0 && use.ownIcons >= MIN_OWN_ICONS && use.ownIcons > use.systemIcons) {
    findings.push(
      `${use.ownIcons} icons on the page are not from the system's icon set (${use.systemIcons} are): take every icon from the set`
    );
  }
  return findings;
}
