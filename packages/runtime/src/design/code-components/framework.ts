import path from "node:path";

import type { ComponentEntry } from "../design-system-components.js";
import type { ParsedModule } from "./parse.js";

/**
 * Which framework a component file is written for, and what the importer
 * needs to know about it that is not framework code: single-file components
 * (`.svelte`, `.vue`) are one component per file, named by the capitalized
 * file name or by the name a barrel re-exports their default under; any other
 * component module is React.
 */

export type Framework = "react" | "svelte" | "vue";

/** The frameworks whose components are one file each, by extension. */
const SINGLE_FILE: Readonly<Record<string, Exclude<Framework, "react">>> = {
  ".svelte": "svelte",
  ".vue": "vue"
};

export const SINGLE_FILE_EXTENSIONS: readonly string[] = Object.keys(SINGLE_FILE);

const NAMES: Readonly<Record<Framework, string>> = {
  react: "React",
  svelte: "Svelte",
  vue: "Vue"
};

export const frameworkOf = (file: string): Framework =>
  SINGLE_FILE[path.posix.extname(file)] ?? "react";

export const isSingleFileComponent = (file: string): boolean =>
  path.posix.extname(file) in SINGLE_FILE;

/** `my-card` → `MyCard`; null when the name has no letter to start with. */
export function pascalName(text: string): string | null {
  const words = text.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const name = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join("");
  return /^[A-Z]/.test(name) ? name : null;
}

/** `my-card.vue` → `MyCard`. */
export const componentName = (file: string): string | null =>
  pascalName(path.posix.basename(file, path.posix.extname(file)));

/** "React", "Svelte and Vue", "React, Svelte and Vue": the web frameworks the catalog's sources are written for. */
export function frameworksOf(
  entries: ReadonlyArray<Pick<ComponentEntry, "source" | "platform">>
): string {
  const used = new Set(
    entries.flatMap((entry) =>
      entry.platform === undefined && entry.source ? [frameworkOf(entry.source)] : []
    )
  );
  const names = (Object.keys(NAMES) as Framework[]).filter((f) => used.has(f)).map((f) => NAMES[f]);
  if (names.length === 0) return NAMES.react;
  return names.length === 1
    ? names[0]!
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]!}`;
}

/** The capitalized name a module re-exports the default of `file` under (`export { default as Button } from "./Foo.vue"`). */
export function reexportedName(
  file: string,
  modules: ReadonlyMap<string, { parsed: ParsedModule }>,
  resolve: (importer: string, specifier: string) => string | undefined
): string | undefined {
  for (const [from, { parsed }] of modules) {
    for (const reexport of parsed.reexports) {
      const hit = reexport.names?.find(
        (name) => name.imported === "default" && /^[A-Z]/.test(name.exported)
      );
      if (hit && resolve(from, reexport.from) === file) return hit.exported;
    }
  }
  return undefined;
}
