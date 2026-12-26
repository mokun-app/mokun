/**
 * `mokun/design-system` — a project's `DESIGN.md` as a HISTORY source: a chat
 * project's (Design tab) or, on the code surface, a workspace's with a
 * `design-system/` folder beside it. The full file is written once into
 * history; a changed file appends the complete new version once; a removed
 * file appends a short notice. Nothing enters the system prompt, so picking
 * another design system mid-project costs no re-prefill. A system the code
 * surface holds (`codeDir` set) is told with workspace paths and without the
 * chat tools and page-asset copying the code surface does not have. The
 * component catalog is told once per kind: slides of a sample deck by the
 * medium, code components (web bundle, native recreations, with their stale
 * flag) as the page kit of every medium. All of it is a function of the
 * serialized value, which the version covers: no clock, catalog order.
 */

import path from "node:path";

import { UNAVAILABLE } from "../types.js";
import { defineContextSource } from "../source.js";
import type { AmbientInputStore } from "../ambient-inputs.js";
import { componentListingLines } from "../../../design/design-system-component-listing.js";
import { DESIGN_OUTPUT_TYPE_NAMES } from "../../../tools/artifact/design-project.js";
import type { ProjectOfficeTemplate } from "../../../design/project-office-template.js";
import {
  NO_STYLESHEET_OUTPUT_TYPES,
  NOTICE_COLOR_ROLES,
  type ProjectDesignSystem
} from "../../../design/project-design-system.js";

export const MOKUN_DESIGN_SYSTEM_KEY = "mokun/design-system";

/** `present: false` is an explicit "no DESIGN.md" (unavailable keeps the last value). */
export type DesignSystemSourceValue =
  ({ present: true } & ProjectDesignSystem) | { present: false };

const USE =
  "Use only its colors, type and spacing: map them onto CSS custom properties in :root once and reference those variables.";

const USE_IN_CODE =
  "Use only its colors, type and spacing, written through this codebase's own styling layer (theme, tokens or CSS variables).";

/** It outranks every default look a tool card or skill names (Mokun palettes, a topic-specific direction). */
const PRECEDENCE =
  "It overrides any default palette, theme or visual direction a tool or skill suggests (the Mokun light/dark palettes, a topic-specific direction).";

const PRECEDENCE_IN_CODE =
  "It overrides any default palette, theme or visual direction a tool or skill suggests.";

/** Role labels of the token list (model-facing, English like every harness notice). */
const ROLE_LABELS: Readonly<Record<string, string>> = {
  bg: "page",
  surface: "surface",
  fg: "text",
  "fg-2": "secondary text",
  muted: "muted text",
  border: "border",
  accent: "accent",
  "accent-on": "text on accent",
  success: "success",
  "success-on": "text on success",
  warn: "warning",
  "warn-on": "text on warning",
  danger: "danger",
  "danger-on": "text on danger",
  focus: "focus"
};

const MAX_LISTED_NAMES = 24; // @provenance cap

const list = (names: readonly string[]): string =>
  names.length > MAX_LISTED_NAMES
    ? `${names.slice(0, MAX_LISTED_NAMES).join(", ")} (+${names.length - MAX_LISTED_NAMES} more)`
    : names.join(", ");

const isCode = (value: ProjectDesignSystem): boolean => value.codeDir !== undefined;

/** A path relative to the folder holding `DESIGN.md`, as the surface's tools resolve it. */
const inWorkspace = (value: ProjectDesignSystem, rel: string): string =>
  value.codeDir ? path.posix.join(value.codeDir, rel) : rel;

/**
 * A file of the design-system folder as a page names it: chat — the
 * page-relative link path (never a read path); code — the workspace path.
 */
const linked = (value: ProjectDesignSystem, file: string): string =>
  inWorkspace(value, `design-system/${file}`);

/** The absolute read path of a file in the project's design-system folder. */
const readPath = (filesDir: string, file: string): string => path.join(filesDir, file);

/** Tools resolve relative paths in the chat folder, which holds no design-system/ folder. */
const readHint = (filesDir: string): string =>
  `The chat folder has no design-system/ folder: read a system file by its absolute path (${readPath(filesDir, "<file>")}); the design-system/<file> copy next to a page exists only once that page links it and is written.`;

/** Where the code surface's files stand: in the workspace, a hand-off folder being Mokun's and short-lived. */
function codeFilesIntro(value: ProjectDesignSystem, dir: string): string {
  return `Its files are in ${dir} (inside this workspace). ${
    value.handoff
      ? "This hand-off folder belongs to Mokun and the next hand-off replaces it: copy the fonts, logos and assets you use into the project instead of linking here."
      : "Link a stylesheet, font or logo from a page by a path relative to that page."
  }`;
}

function filesLines(value: ProjectDesignSystem): string[] {
  const dir = value.filesDir;
  if (!dir) return [];
  if (NO_STYLESHEET_OUTPUT_TYPES.has(value.outputType ?? "")) {
    return [
      `Its files are in ${dir}. ${readHint(dir)} This medium cannot link them from the page: follow the output type's skill for how the tokens, fonts and logos are used.`
    ];
  }
  const code = isCode(value);
  const sheet = value.stylesheets?.[0];
  const files = value.files;
  const link = (file: string): string => linked(value, file);
  const lines = code
    ? [codeFilesIntro(value, dir)]
    : [
        `Its files are in ${dir}. ${readHint(dir)}`,
        `Link each from a page by the path design-system/<file>, relative to the page (never ../ or an absolute path): after every write Mokun copies each linked file — and the fonts and images a linked stylesheet loads — next to the page, so the preview and every export (PDF, PNG, HTML, ZIP, video) show it. Do not copy them yourself.`
      ];
  if (sheet) {
    const declares = `it declares the tokens below${files?.fonts.some((font) => font.family) ? " and loads the fonts" : ""}.`;
    lines.push(
      code
        ? `- Stylesheet: ${link(sheet)} — ${declares}`
        : `- Stylesheet: ${link(sheet)} — put <link rel="stylesheet" href="${link(sheet)}"> in every page's <head>; ${declares}`
    );
  }
  const others = [...(value.stylesheets ?? []).slice(1), ...(files?.styles ?? [])];
  if (others.length > 0) lines.push(`- Other stylesheets: ${list(others.map(link))}`);
  if (files?.fonts.length) {
    lines.push(
      `- Fonts: ${list(files.fonts.map((font) => (font.family ? `${font.family} (${link(font.file)})` : link(font.file))))}${sheet ? ` — ${sheet} already loads them` : ""}`
    );
  }
  if (files?.images.length) {
    lines.push(`- Logos and images: ${list(files.images.map(link))}`);
  }
  if (value.icons) {
    lines.push(
      `- Icons: ${value.icons.count}, listed by name in ${readPath(dir, value.icons.file)} — use them before any other icon; inline the SVG, and a one-color icon takes the page's \`color\`.`
    );
    if (value.icons.sheets?.length) {
      lines.push(
        `- Icon sheets: ${list(value.icons.sheets.map((sheet) => readPath(dir, sheet)))} — pictures of the icons with each name beneath; look at them to pick icons by look (a name often says nothing about the drawing), then inline the chosen icon's file.`
      );
    }
  }
  if (files?.docs.length) {
    lines.push(
      `- Guidelines and references (read before designing, by absolute path): ${list(files.docs.map((doc) => readPath(dir, doc)))}`
    );
  }
  if (files?.more) lines.push(`- (${files.more} more files in that folder)`);
  return lines;
}

/** The slide ratio of the deck stage canvas (1920×1080). */
const DECK_STAGE_RATIO = "16:9";

/**
 * Layouts the notice names; the rest are counted and stay in the catalog file.
 * A template's master rarely carries more than a few dozen.
 * @provenance cap
 */
const MAX_LISTED_LAYOUTS = 40;

/**
 * Component ids named per layout; the catalog has the rest.
 * @provenance cap
 */
const MAX_LAYOUT_COMPONENTS = 6;

const BUILT_NOTE =
  " A layout that names components has finished slides built on exactly it (ids as in the component list): a slide on that layout starts from the fitting one.";

/** What follows a layout's name: its picture and the components built on it. */
function layoutNote(picture: string | undefined, ids: readonly string[] | undefined): string {
  const shown = ids?.slice(0, MAX_LAYOUT_COMPONENTS) ?? [];
  const rest = (ids?.length ?? 0) - shown.length;
  const built =
    shown.length > 0 ? `components ${shown.join(", ")}${rest > 0 ? ` +${rest}` : ""}` : "";
  const parts = [picture, built].filter((part): part is string => !!part);
  return parts.length > 0 ? ` (${parts.join("; ")})` : "";
}

/**
 * The template's slide layouts by name and picture, bounded; `built` (a deck's
 * list) names the components built on each layout, in template order — the
 * first layouts of a template are its basic ones, which a deck needs even where
 * no component sits on them.
 */
function layoutListLine(
  template: ProjectOfficeTemplate,
  dir: string,
  templateFile: string,
  built?: ReadonlyMap<string, readonly string[]>
): string {
  const more = Math.max(0, template.layouts.length - MAX_LISTED_LAYOUTS);
  const layouts = template.layouts
    .slice(0, MAX_LISTED_LAYOUTS)
    .map(
      (layout) =>
        `${JSON.stringify(layout.name)}${layoutNote(layout.picture, built?.get(layout.name))}`
    );
  const catalog = readPath(dir, "office-template.json");
  const note = built && built.size > 0 ? BUILT_NOTE : "";
  return `This system comes from the Office template ${templateFile} (slides ${template.slideRatio}). Its slide layouts, each with its picture file under ${dir}/: ${list(layouts)}${more > 0 ? ` (+${more} more in ${catalog})` : ""}. The placeholder boxes of every layout, in percent of the slide, are in ${catalog}.${note}`;
}

function deckRule(template: ProjectOfficeTemplate): string {
  return `each slide declares its layout with data-layout="<name exactly as listed>", gives its title, footer, date and slide number data-ph="title|ftr|dt|sldNum" in the layout's placeholder boxes, and marks every other element that only rebuilds the layout's chrome (logo, rules, background) with data-layout-part.${template.slideRatio === DECK_STAGE_RATIO ? "" : ` The deck canvas stays ${DECK_STAGE_RATIO} although the template is ${template.slideRatio}.`}`;
}

/**
 * A system imported from an Office template, told the way the project's medium
 * uses it. Its slide layouts and the deck rule reach only a design that is or
 * may become a deck, and the design-system design that maintains them; any
 * other design takes the system's colors, type, icons and logos; a chat
 * project's PowerPoint files start from the original template. No tool is
 * named: a surface without an Office creator reads the same sentences.
 */
function officeTemplateLines(value: ProjectDesignSystem): string[] {
  const template = value.officeTemplate;
  const dir = value.filesDir;
  if (!template || !dir) return [];
  const templateFile = readPath(dir, template.source);
  const medium = value.outputType;
  if (isCode(value)) {
    return [
      `This system comes from the Office template ${templateFile}. Its slide layouts belong to slide decks; for the interface you build take its colors, type, icons and logos.`
    ];
  }
  if (!medium) {
    return [
      `This system comes from the Office template ${templateFile}. PowerPoint documents for this project are built on it, so its masters, layouts, logos and theme carry over — give that absolute path as the template when creating one.`
    ];
  }
  if (medium === "deck") {
    return [
      layoutListLine(template, dir, templateFile, new Map(value.components?.byLayout)),
      `A slide deck follows the deck guidance for such a template: ${deckRule(template)}`
    ];
  }
  const layouts = layoutListLine(template, dir, templateFile);
  if (medium === "auto") {
    return [
      layouts,
      `If this design becomes a slide deck, it follows the deck guidance for such a template: ${deckRule(template)} Any other medium takes only the system's colors, type, icons and logos.`
    ];
  }
  if (medium === "design_system") {
    return [
      layouts,
      `Keep \`${template.source}\`, office-template.json and the layout pictures unchanged in the system: decks made with it declare these layouts.`
    ];
  }
  const name = (DESIGN_OUTPUT_TYPE_NAMES as Readonly<Record<string, string>>)[medium] ?? "design";
  return [
    `This system comes from the Office template ${templateFile}. Its slide layouts belong to slide decks; for this ${name} take its colors, type, icons and logos.`
  ];
}

/**
 * Sections named in the component line; the rest are counted. A deck rarely has
 * more than a dozen.
 * @provenance cap
 */
const MAX_LISTED_SECTIONS = 12;

function componentSummary(components: NonNullable<ProjectDesignSystem["components"]>): string {
  const sections = components.sections
    .slice(0, MAX_LISTED_SECTIONS)
    .map((section) => `${section.name} (${section.count})`);
  const more = components.sections.length - sections.length;
  return `${components.count} ${components.count === 1 ? "component" : "components"}${
    sections.length > 0
      ? `, grouped by section: ${sections.join(", ")}${more > 0 ? ` (+${more} more)` : ""}`
      : ""
  }`;
}

type NoticeComponents = NonNullable<ProjectDesignSystem["components"]>;

/**
 * The slides of a sample deck, kept as components, told the way the project's
 * medium uses them: a deck lists them and builds its slides from them, the
 * design-system design curates them into a building kit, and any other design
 * takes their look and not their slide positions. No tool is named.
 */
function slideComponentLines(value: ProjectDesignSystem, components: NoticeComponents): string[] {
  const dir = value.filesDir;
  if (!dir) return [];
  const catalog = readPath(dir, components.file);
  const summary = componentSummary(components);
  const kit = value.stylesheets?.includes("components.css")
    ? ` Its classes are in ${linked(value, "components.css")}.`
    : "";
  const where = `in ${catalog} (each entry: title, layout, what it holds, the picture and the HTML snippet, both under ${dir}/components/)`;
  const build =
    "build slides from them: choose the closest component for each slide, look at its picture, copy its snippet with its data-component attributes, keep its geometry and classes and fill only its content, slot by slot (each text, picture, icon, table and chart carries a unique data-slot id; an icon slot takes an icon file path from the icon list). Add no box, card, fill, shadow or icon treatment that no component shows.";
  const listing = (): string[] => componentListingLines(components, catalog);
  const look =
    "take their look — colors, type sizes, radii, icon treatment — not their slide positions.";
  switch (isCode(value) ? "code" : value.outputType) {
    case undefined:
      return [`This system also has ${summary} (slide compositions with exact geometry) ${where}.`];
    case "deck":
      return [
        `This system has ${summary} (slide compositions with exact geometry) ${where}; ${build}`,
        ...listing()
      ];
    case "auto":
      return [
        `This system has ${summary} (slide compositions with exact geometry) ${where}. If this design becomes a slide deck, ${build} Any other medium: ${look}${kit}`,
        ...listing()
      ];
    case "design_system":
      return [
        `This system has ${summary} ${where}. Curate them into the system's building kit: name each by what it is, say when to use it, and move the styles they share into classes that work in a slide and in a flowing page; keep ${components.file} and the snippets and pictures unchanged as references.${kit}`
      ];
    default:
      return [`This system has ${summary} ${where}. They are slide compositions: ${look}${kit}`];
  }
}

/** Platforms of native recreations as a model reads them; an unlisted one keeps its identifier. */
const PLATFORM_LABELS: Readonly<Record<string, string>> = { swiftui: "SwiftUI" };

/** How a page takes a code component's snippet or mounts the real one from the bundle. */
function codeUse(value: ProjectDesignSystem, components: NoticeComponents, dir: string): string {
  const kit = components.code!;
  const snippets = `${dir}/components/`;
  const mount = kit.bundle
    ? `, or mount the real component: link ${linked(value, "components/bundle.css")} in <head> and ${linked(value, "components/bundle.js")} before </body>, then call ${
        kit.bundle.namespace
          ? `window.${kit.bundle.namespace}.mount(element, "<Name>", props)`
          : "mount(element, name, props) on the window namespace components/bundle.d.ts names"
      } (the component's README says whether it mounts and gives the call with sample props)`
    : "";
  const native =
    kit.platforms.length > 0
      ? ` A ${kit.platforms.map((platform) => PLATFORM_LABELS[platform] ?? platform).join("/")} component's snippet is a web recreation written from the native source, not the view itself: copy it as it is; its picture, where there is one, shows the real view.`
      : "";
  return `Pages use these components, never look-alikes: where a component fits, copy its snippet (a file in ${snippets}) into the page with workspace_append \`from\`, keep its data-component attributes and classes and change only the content${mount}.${native}`;
}

/**
 * The code components of a system (a web bundle's, a native view's
 * recreation) told the way the medium uses them: every page medium copies
 * the snippet or mounts the bundle and never restates one; the design-system
 * design curates them; HTML email takes only their look; the code surface
 * rebuilds them in its own components. The stale set is part of the listing.
 */
function codeComponentLines(value: ProjectDesignSystem, components: NoticeComponents): string[] {
  const kit = components.code;
  const dir = value.filesDir;
  if (!kit || !dir) return [];
  const catalog = readPath(dir, components.file);
  const kinds = [
    ...(kit.web > 0 ? ["web"] : []),
    ...kit.platforms.map((platform) => `${PLATFORM_LABELS[platform] ?? platform} recreations`)
  ];
  const summary = `${kit.count} code ${kit.count === 1 ? "component" : "components"} (${kinds.join(", ")})`;
  const has = `${summary} built from the product's codebase, listed in ${catalog} (each entry: title, source file, props, the snippet, its README and a picture where one was taken).`;
  const classes = value.stylesheets?.includes("components.css")
    ? ` Its classes are in ${linked(value, "components.css")}.`
    : "";
  const medium = isCode(value) ? "code" : value.outputType;
  const what =
    medium === "code"
      ? `This system has ${has} Take the snippets as the reference for markup, props and states of the interface you build: the codebase's own components win over a copy.`
      : medium === "design_system"
        ? `This system has ${has} Curate them into the system's building kit: name each by what it is, say when to use it and list it in DESIGN.md under Components with its files; keep ${components.file}, the snippets, READMEs${kit.bundle ? ", the bundle" : ""} and data-component marks unchanged and never restate one as a look-alike.${classes}`
        : medium === "html_email"
          ? `This system has ${has} An email cannot load a bundle or a class file: take their look — markup, colors, type sizes, radii — and write it inline as the output type's skill describes.`
          : `This system has ${has} ${codeUse(value, components, dir)}${classes}`;
  const { picturePattern, htmlPattern } = kit;
  const listing = componentListingLines(
    {
      count: kit.count,
      items: components.items.filter((item) => item.code),
      ...(picturePattern ? { picturePattern } : {}),
      ...(htmlPattern ? { htmlPattern } : {})
    },
    catalog,
    undefined,
    kit
  );
  return [what, ...listing];
}

/** The slides and the code components of the catalog, each told by its own rule. */
function componentLines(value: ProjectDesignSystem): string[] {
  const components = value.components;
  if (!components || !value.filesDir) return [];
  const codeCount = components.code?.count ?? 0;
  const slides: NoticeComponents = {
    ...components,
    count: components.count - codeCount,
    items: components.items.filter((item) => !item.code)
  };
  return [
    ...(slides.count > 0 ? slideComponentLines(value, slides) : []),
    ...codeComponentLines(value, components)
  ];
}

/** What the source of the system changed since pages were written — the earlier versions those pages keep. */
function driftLines(value: ProjectDesignSystem): string[] {
  const drift = value.drift;
  if (!drift) return [];
  const parts = [
    ...(drift.components.length > 0 ? [`components ${list(drift.components)}`] : []),
    ...(drift.tokens.length > 0 ? [`tokens ${list(drift.tokens.map((name) => `--${name}`))}`] : [])
  ];
  return [
    `The system's source changed and the files above are current: ${parts.join("; ")}. A page built from them earlier keeps the earlier version (the preview marks it outdated); a page you write or edit takes the current one.`
  ];
}

function tokenLines(value: ProjectDesignSystem): string[] {
  const tokens = value.tokens;
  if (!tokens) return [];
  const { names } = tokens;
  const colors = NOTICE_COLOR_ROLES.flatMap((role) =>
    names.colors[role] ? [`${ROLE_LABELS[role]} ${names.colors[role]}`] : []
  );
  if (names.focusRing) colors.push(`focus ring ${names.focusRing}`);
  const families = (["display", "body", "mono"] as const).flatMap((role) =>
    names.fonts[role]
      ? [
          `${role} ${names.fonts[role]}${tokens.families[role] ? ` (${tokens.families[role]})` : ""}`
        ]
      : []
  );
  const lines = [
    `Tokens by role (custom properties of ${inWorkspace(value, tokens.source)}) — write var(--name), never the value; the names are listed here, so reading that file is not needed:`,
    ...(colors.length ? [`- colors: ${colors.join(" · ")}`] : []),
    names.series.length
      ? `- chart series, in order: ${list(names.series)}`
      : "- chart series: none declared — take the accent, then the system's other colors, in a fixed order",
    ...(names.others.length ? [`- other colors: ${list(names.others)}`] : []),
    ...(families.length ? [`- fonts: ${families.join(" · ")}`] : []),
    ...(names.radii.length ? [`- radii: ${list(names.radii)}`] : []),
    ...(names.spacing.length ? [`- spacing: ${list(names.spacing)}`] : []),
    ...(names.shadows.length ? [`- shadows: ${list(names.shadows)}`] : [])
  ];
  if (tokens.themeSelectors.length > 0) {
    lines.push(
      `Themes: the base values sit on :root; the stylesheet switches them under ${tokens.themeSelectors.map((selector) => `\`${selector}\``).join(" and ")} — let a page follow these (set data-theme on <html> to force one), never redefine the tokens.`
    );
  }
  return lines;
}

/** With a stylesheet the tokens already exist as CSS custom properties: link them, never retype. */
function useLine(value: ProjectDesignSystem): string {
  const sheet = value.stylesheets?.[0];
  if (NO_STYLESHEET_OUTPUT_TYPES.has(value.outputType ?? "")) {
    return "Use only its colors, type and spacing, written the way the output type's skill describes.";
  }
  if (isCode(value)) return USE_IN_CODE;
  if (!sheet || !value.filesDir) return USE;
  return `Use only its tokens: link ${linked(value, sheet)} and reference its custom properties instead of literal values.`;
}

function truncationLines(value: ProjectDesignSystem): string[] {
  if (!value.truncated) return [];
  const omitted = value.omittedSections ?? [];
  const rest = value.designPath
    ? ` Read the rest with workspace_read on ${value.designPath} before designing what those sections cover.`
    : "";
  return [
    omitted.length > 0
      ? `(The file is long; this is its beginning, cut at a section boundary. Not shown: ${list(omitted)}.${rest})`
      : `(The file is long; this is its beginning.${rest})`
  ];
}

function render(value: ProjectDesignSystem, lead: string): string {
  return [
    `[DESIGN SYSTEM] ${lead} ${useLine(value)} ${isCode(value) ? PRECEDENCE_IN_CODE : PRECEDENCE}`,
    ...truncationLines(value),
    ...filesLines(value),
    ...officeTemplateLines(value),
    ...componentLines(value),
    ...driftLines(value),
    ...tokenLines(value),
    "",
    value.content.trim()
  ].join("\n");
}

/** What the notice calls the file, and how it opens: a chat project's DESIGN.md or a workspace's design system. */
function leads(value: ProjectDesignSystem): { file: string; follows: string; changed: string } {
  if (!isCode(value)) {
    return {
      file: "DESIGN.md",
      follows: "This project's DESIGN.md follows.",
      changed: "This project's DESIGN.md changed — this version replaces the earlier one."
    };
  }
  const file = inWorkspace(value, "DESIGN.md");
  return {
    file,
    follows: `This workspace's design system (${file}) follows.`,
    changed: `This workspace's design system (${file}) changed — this version replaces the earlier one.`
  };
}

export function createDesignSystemContextSource(store: AmbientInputStore) {
  return defineContextSource<DesignSystemSourceValue>({
    key: MOKUN_DESIGN_SYSTEM_KEY,
    placement: "history",
    serialize: (value) => value,
    deserialize: (json) => json as DesignSystemSourceValue,
    equal: (a, b) => (a.present ? a.version : "") === (b.present ? b.version : ""),
    load: () => {
      const designSystem = store.get().designSystem;
      if (designSystem === undefined) return UNAVAILABLE;
      return designSystem ? { present: true, ...designSystem } : { present: false };
    },
    renderBaseline: (value) => (value.present ? render(value, leads(value).follows) : ""),
    renderUpdate: (previous, current) => {
      if (!current.present) {
        if (!previous.present) return "";
        return isCode(previous)
          ? `[DESIGN SYSTEM] This workspace no longer has a design system (${leads(previous).file}) — the earlier one no longer applies.`
          : "[DESIGN SYSTEM] This project no longer has a DESIGN.md — the earlier design system no longer applies; follow the template's own look.";
      }
      return previous.present
        ? render(current, leads(current).changed)
        : render(current, leads(current).follows);
    }
  });
}
