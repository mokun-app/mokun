import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";

/**
 * The component catalog of a design system: `components.json` at the root of
 * its files, one entry per slide of a sample deck. Written by an importer
 * (`design-system-office-components.ts`), read here for the project notice — a
 * system has components exactly when this file lists some.
 */

export const COMPONENTS_FILE = "components.json";

/** The attribute a snippet carries on its slide and its top-level elements; a page keeps it when it copies them. */
export const COMPONENT_MARK = "data-component";

/** What a slide holds, counted from its structure. */
export interface ComponentContents {
  /** Shapes that carry text. */
  text: number;
  /** Shapes without text (rules, panels, decoration). */
  shapes: number;
  /** Pictures that are not icons. */
  pictures: number;
  /** Names (`icons.json`) of the icons it places. */
  icons: string[];
  tables: number;
  charts: number;
  groups: number;
}

/** One prop of a component built from code: what its source declares. */
export interface ComponentProp {
  name: string;
  /** The declared type as written (bounded). */
  type?: string;
  required: boolean;
  /** The values of a string-literal union type, in declaration order. */
  values?: string[];
  /** The default a destructured parameter gives it, as written. */
  default?: string;
}

/** A file a component was built from, with the content hash it had then. */
export interface ComponentInput {
  /** Relative to the codebase's root, `/`-separated. */
  file: string;
  /** Hex digest prefix of the file's bytes (`code-components/inputs.ts`). */
  hash: string;
}

/** A token a native component's recreation reads: the custom property it is written as and the value the code gives it. */
export interface ComponentTokenUse {
  /** The custom property (`--theme-ink`). */
  name: string;
  value: string;
  /** The dark theme's value, for a color that has one. */
  dark?: string;
  /** The declaration it was read from (`Theme.ink`). */
  declared: string;
}

export interface ComponentEntry {
  /** The stem of its files: `NN-<slug>` for a slide, the component's name as a slug for one built from code. */
  id: string;
  /** The slide's title text (data, in the deck's language), else its layout name, else `Slide N`. */
  title: string;
  /** The deck section the slide sits in, when the deck has sections. */
  section?: string;
  /** The slide layout's name. */
  layout: string;
  /** PNG of the original slide, relative to the system's files folder. */
  picture?: string;
  /** The HTML snippet on the deck stage, relative to the system's files folder. */
  html: string;
  contains: ComponentContents;
  /** What the conversion approximated or skipped, one short line each. */
  notes: string[];
  /** A component built from code: the file that defines it, relative to the source's root. */
  source?: string;
  /** A component built from code: its props. */
  props?: ComponentProp[];
  /** A component built from code: the files it was built from (its source first) with their hashes. */
  inputs?: ComponentInput[];
  /** A component built from code: its README, relative to the system's files folder. */
  readme?: string;
  /** A native component (`swiftui`): the snippet is a web recreation of it and `picture`, when there is one, shows the real component. */
  platform?: string;
  /** A native component: the token values its recreation uses. */
  tokens?: ComponentTokenUse[];
}

/** One component as the notice lists it: enough to choose it without opening a file. */
export interface ComponentItem {
  id: string;
  title: string;
  section?: string;
  /** Short facts about what it holds: icon names, a table, a chart, pictures, a code component's props. */
  holds: string[];
  /** A code component whose source changed after its snippet was built and that is not rebuilt yet. */
  stale?: true;
  /** Built from code (its entry names a source file), not a slide of a sample deck. */
  code?: true;
}

/** What the notice tells about the code components of a system (web bundle and native recreations) as a group. */
export interface CodeComponentKit {
  /** Entries built from code, over the whole catalog. */
  count: number;
  /** Entries that are web components (no platform). */
  web: number;
  /** The platforms of native recreations (`swiftui`), sorted. */
  platforms: string[];
  /** `components/bundle.js` is there; its `window.<Namespace>` when `bundle.d.ts` names it. */
  bundle?: { namespace?: string };
  /** Files of the first code component with its id replaced by `<id>`, where they contain it. */
  htmlPattern?: string;
  readmePattern?: string;
  picturePattern?: string;
}

export interface DesignSystemComponents {
  count: number;
  /** The first components in deck order, bounded (`MAX_ITEMS`); the catalog file has the rest. */
  items: ComponentItem[];
  /** The path of the first entry's files with its id replaced by `<id>`, when it appears in them. */
  picturePattern?: string;
  htmlPattern?: string;
  /** `components.json`, relative to the files folder. */
  file: string;
  /** Component ids per slide layout (name as written), in catalog order, over every entry; layouts without components are absent. */
  byLayout: Array<[layout: string, ids: string[]]>;
  /** Sections of the sample deck's slides with their component counts, in deck order; components outside a section and code components are not listed. */
  sections: Array<{ name: string; count: number }>;
  /** The code components as a group; absent when the catalog holds none. */
  code?: CodeComponentKit;
  /** The snippet and picture files, relative to the files folder. */
  files: string[];
}

/**
 * Entries read at all.
 * @provenance cap
 */
const MAX_READ_COMPONENTS = 2_000;
/**
 * Components kept for the notice's listing; a deck library is rarely larger.
 * @provenance cap
 */
const MAX_ITEMS = 200;
/**
 * Icon names told per component; the snippet has the rest.
 * @provenance cap
 */
const MAX_HELD_ICONS = 3;
/** @provenance cap */
const MAX_CATALOG_BYTES = 8_000_000;
/** @provenance cap */
const MAX_NAME_LENGTH = 200;

/** A relative path inside the system's files folder, or undefined. */
export function relativeFile(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length === 0 || value.length > 300) return undefined;
  if (/\p{Cc}/u.test(value) || value.includes("\\")) return undefined;
  const normalized = path.posix.normalize(value);
  if (path.posix.isAbsolute(normalized) || normalized === ".." || normalized.startsWith("../")) {
    return undefined;
  }
  return normalized;
}

const label = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_NAME_LENGTH
    ? value.replace(/\p{Cc}+/gu, " ").trim() || undefined
    : undefined;

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

const names = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => {
        const name = label(entry);
        return name ? [name] : [];
      })
    : [];

function contentsOf(value: unknown): ComponentContents {
  const record = asRecord(value);
  return {
    text: count(record?.text),
    shapes: count(record?.shapes),
    pictures: count(record?.pictures),
    icons: names(record?.icons),
    tables: count(record?.tables),
    charts: count(record?.charts),
    groups: count(record?.groups)
  };
}

/**
 * Props read per component.
 * @provenance cap
 */
const MAX_READ_PROPS = 40;
/**
 * Files read per component: a component reaching more files than this is a page.
 * @provenance cap
 */
export const MAX_COMPONENT_INPUTS = 200;

const INPUT_HASH = /^[0-9a-f]{16}$/;

function inputsOf(value: unknown): ComponentInput[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_COMPONENT_INPUTS).flatMap((item): ComponentInput[] => {
    const input = asRecord(item);
    const file = relativeFile(input?.file);
    const hash = input?.hash;
    return file && typeof hash === "string" && INPUT_HASH.test(hash) ? [{ file, hash }] : [];
  });
}

function propsOf(value: unknown): ComponentProp[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_READ_PROPS).flatMap((item): ComponentProp[] => {
    const prop = asRecord(item);
    const name = label(prop?.name);
    if (!name) return [];
    const type = label(prop?.type);
    const fallback = label(prop?.default);
    const values = names(prop?.values);
    return [
      {
        name,
        ...(type ? { type } : {}),
        required: prop?.required === true,
        ...(values.length > 0 ? { values } : {}),
        ...(fallback ? { default: fallback } : {})
      }
    ];
  });
}

/**
 * Token uses read per native component.
 * @provenance cap
 */
const MAX_READ_TOKEN_USES = 60;

function tokenUsesOf(value: unknown): ComponentTokenUse[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_READ_TOKEN_USES).flatMap((item): ComponentTokenUse[] => {
    const use = asRecord(item);
    const name = label(use?.name);
    const tokenValue = label(use?.value);
    const declared = label(use?.declared);
    if (!name || !tokenValue || !declared) return [];
    const dark = label(use?.dark);
    return [{ name, value: tokenValue, ...(dark ? { dark } : {}), declared }];
  });
}

/** The entries of a parsed `components.json` that name files inside the system, in file order. */
export function parseComponentIndex(raw: unknown): ComponentEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_READ_COMPONENTS).flatMap((item): ComponentEntry[] => {
    const entry = asRecord(item);
    const id = label(entry?.id);
    const title = label(entry?.title);
    const html = relativeFile(entry?.html);
    if (!id || !title || !html) return [];
    const picture = relativeFile(entry?.picture);
    const section = label(entry?.section);
    const source = relativeFile(entry?.source);
    const props = propsOf(entry?.props);
    const inputs = inputsOf(entry?.inputs);
    const readme = relativeFile(entry?.readme);
    const platform = label(entry?.platform);
    const tokens = tokenUsesOf(entry?.tokens);
    return [
      {
        id,
        title,
        ...(section ? { section } : {}),
        layout: label(entry?.layout) ?? "",
        ...(picture ? { picture } : {}),
        html,
        contains: contentsOf(entry?.contains),
        notes: names(entry?.notes),
        ...(source ? { source } : {}),
        ...(props.length > 0 ? { props } : {}),
        ...(inputs.length > 0 ? { inputs } : {}),
        ...(readme ? { readme } : {}),
        ...(platform ? { platform } : {}),
        ...(tokens.length > 0 ? { tokens } : {})
      }
    ];
  });
}

/** Sections in the order the deck met them, with their component counts. */
function sectionsOf(entries: readonly ComponentEntry[]): DesignSystemComponents["sections"] {
  const sections = new Map<string, number>();
  for (const entry of entries) {
    if (entry.section) sections.set(entry.section, (sections.get(entry.section) ?? 0) + 1);
  }
  return [...sections].map(([name, size]) => ({ name, count: size }));
}

/**
 * The ids of the components built on each slide layout, by the layout's exact
 * name (compared as written), in catalog order. One owner for the notice's
 * layout list and the README's.
 */
export function componentsByLayout(
  entries: ReadonlyArray<Pick<ComponentEntry, "id" | "layout">>
): Array<[layout: string, ids: string[]]> {
  const byLayout = new Map<string, string[]>();
  for (const { id, layout } of entries) {
    if (layout) byLayout.set(layout, [...(byLayout.get(layout) ?? []), id]);
  }
  return [...byLayout];
}

/**
 * Props named per component in the listing.
 * @provenance cap
 */
const MAX_LISTED_PROPS = 5;

/** The prop names of a component built from code, as one listing fact (`props variant, size +2`). */
function propsFact(props: readonly ComponentProp[] | undefined): string[] {
  if (!props || props.length === 0) return [];
  const rest = props.length - MAX_LISTED_PROPS;
  const shown = props.slice(0, MAX_LISTED_PROPS).map((prop) => prop.name);
  return [`props ${shown.join(", ")}${rest > 0 ? ` +${rest}` : ""}`];
}

/** What a component holds, as short facts for the listing. */
function holdsOf(contains: ComponentContents): string[] {
  const { icons, tables, charts, pictures } = contains;
  const shown = icons.slice(0, MAX_HELD_ICONS).join("/");
  const rest = icons.length - MAX_HELD_ICONS;
  return [
    ...(icons.length > 0 ? [`icons ${shown}${rest > 0 ? `+${rest}` : ""}`] : []),
    ...(tables > 0 ? ["table"] : []),
    ...(charts > 0 ? ["chart"] : []),
    ...(pictures > 0 ? [pictures === 1 ? "1 picture" : `${pictures} pictures`] : [])
  ];
}

/** `file` with the component's id replaced by `<id>`, or undefined when it does not contain it. */
const patternOf = (file: string | undefined, id: string): string | undefined =>
  file?.includes(id) ? file.replace(id, "<id>") : undefined;

/** The entries of a design system's `components.json`; empty when it has none or the file is unreadable. */
export function readComponentIndex(filesDir: string): ComponentEntry[] {
  const file = path.join(filesDir, COMPONENTS_FILE);
  try {
    const stat = statSync(file, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.size > MAX_CATALOG_BYTES) return [];
    return parseComponentIndex(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    noteSuppressedError("design.design-system-components.read", error, "probe");
    return [];
  }
}

/** A component built from code (web or native) names its source file; a slide of a sample deck does not. */
export const isCodeEntry = (entry: Pick<ComponentEntry, "source">): boolean =>
  entry.source !== undefined;

/** The `window.<Namespace>` a bundle assigns, from the declaration file written beside it. */
function bundleNamespace(componentsDir: string): string | undefined {
  try {
    const declarations = readFileSync(path.join(componentsDir, "bundle.d.ts"), "utf8");
    return /^declare const (\w+): \1Api;$/m.exec(declarations)?.[1];
  } catch (error) {
    noteSuppressedError("design.design-system-components.bundle-namespace", error, "probe");
    return undefined;
  }
}

function codeKit(
  entries: readonly ComponentEntry[],
  filesDir: string
): CodeComponentKit | undefined {
  const code = entries.filter(isCodeEntry);
  const first = code[0];
  if (!first) return undefined;
  const platforms = [...new Set(code.flatMap((entry) => (entry.platform ? [entry.platform] : [])))];
  const componentsDir = path.join(filesDir, "components");
  const namespace = existsSync(path.join(componentsDir, "bundle.js"))
    ? bundleNamespace(componentsDir)
    : null;
  const readmePattern = patternOf(first.readme, first.id);
  return {
    count: code.length,
    web: code.filter((entry) => !entry.platform).length,
    platforms: platforms.sort(),
    ...(namespace !== null ? { bundle: namespace ? { namespace } : {} } : {}),
    ...filePatterns(first),
    ...(readmePattern ? { readmePattern } : {})
  };
}

/** The listing item of a catalog entry: what the notice and the README name it by. */
export function componentItem(entry: ComponentEntry): ComponentItem {
  return {
    id: entry.id,
    title: entry.title,
    ...(entry.section ? { section: entry.section } : {}),
    holds: [...holdsOf(entry.contains), ...propsFact(entry.props)],
    ...(isCodeEntry(entry) ? { code: true as const } : {})
  };
}

/** The snippet and picture paths of `first` with its id replaced by `<id>`, where they contain it. */
export function filePatterns(
  first: ComponentEntry
): Pick<DesignSystemComponents, "picturePattern" | "htmlPattern"> {
  const picturePattern = patternOf(first.picture, first.id);
  const htmlPattern = patternOf(first.html, first.id);
  return {
    ...(picturePattern ? { picturePattern } : {}),
    ...(htmlPattern ? { htmlPattern } : {})
  };
}

/**
 * The component catalog in a design system's files folder, or null when it has
 * none. `stale` names the code components whose source changed and whose
 * snippet is not rebuilt yet (`design-system-drift.ts` `pending`).
 */
export function readDesignSystemComponents(
  filesDir: string,
  stale?: ReadonlySet<string>
): DesignSystemComponents | null {
  const entries = readComponentIndex(filesDir);
  const first = entries[0];
  if (!first) return null;
  const code = codeKit(entries, filesDir);
  return {
    count: entries.length,
    items: entries.slice(0, MAX_ITEMS).map((entry) => ({
      ...componentItem(entry),
      ...(stale?.has(entry.id) ? { stale: true as const } : {})
    })),
    ...filePatterns(first),
    file: COMPONENTS_FILE,
    byLayout: componentsByLayout(entries),
    sections: sectionsOf(entries.filter((entry) => !isCodeEntry(entry))),
    ...(code ? { code } : {}),
    files: entries.flatMap((entry) => [
      entry.html,
      ...(entry.picture ? [entry.picture] : []),
      ...(entry.readme ? [entry.readme] : [])
    ])
  };
}
