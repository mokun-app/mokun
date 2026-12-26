/**
 * What a design system's component catalog tells about it: the listed items,
 * the code components as a group, sections and file patterns.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  COMPONENTS_FILE,
  componentsByLayout,
  isCodeEntry,
  readComponentIndex,
  type ComponentContents,
  type ComponentEntry,
  type ComponentProp
} from "./design-system-components.js";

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
 * Components kept for the notice's listing; a deck library is rarely larger.
 * @provenance cap
 */
const MAX_ITEMS = 200;
/**
 * Icon names told per component; the snippet has the rest.
 * @provenance cap
 */
const MAX_HELD_ICONS = 3;
/** Sections in the order the deck met them, with their component counts. */
function sectionsOf(entries: readonly ComponentEntry[]): DesignSystemComponents["sections"] {
  const sections = new Map<string, number>();
  for (const entry of entries) {
    if (entry.section) sections.set(entry.section, (sections.get(entry.section) ?? 0) + 1);
  }
  return [...sections].map(([name, size]) => ({ name, count: size }));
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

/** The `window.<Namespace>` a bundle assigns, from the declaration file written beside it. */
function bundleNamespace(componentsDir: string): string | undefined {
  try {
    const declarations = readFileSync(path.join(componentsDir, "bundle.d.ts"), "utf8");
    return /^declare const (\w+): \1Api;$/m.exec(declarations)?.[1];
  } catch (error) {
    noteSuppressedError(
      "design-system-component-summary.design-system-components.bundle-namespace",
      error,
      "probe"
    );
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
