/**
 * Whether a package with declared dependencies needs them installed to work.
 * Declaring one is no proof: a page may load its libraries from a vendored copy
 * through an import map and keep the manifest for their versions only. Asked
 * only when `node_modules` is missing; whatever cannot be ruled out counts as a
 * need.
 */
import { existsSync } from "node:fs";
import path from "node:path";

import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { PackageJsonShape } from "./project-tooling-probe.js";
import { binaryOnPath } from "./project-test-binaries.js";
import { commandLineWords, commandOf } from "../sandbox/shell/shell-safety-commands.js";
import { parseShell } from "../sandbox/shell/shell-parse.js";
import {
  findAuthoredFiles,
  readScannableText,
  workspaceScanPath
} from "../workspace/workspace-scan-utils.js";

/** Sources, pages, styles and configs: where a package is loaded by its name. */
const LOADING_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|mdx|html?|css|s[ac]ss|less|json|ya?ml)$/i;
const MANIFEST_OR_LOCK =
  /(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml)$/;

/**
 * Files read before the answer is "cannot rule it out".
 * @provenance cap
 */
const MAX_LOADING_FILES = 400;

/** Commands of the shell itself, which no PATH lookup finds. */
const SHELL_BUILTINS = new Set([":", ".", "cd", "echo", "exit", "export", "set", "source", "test"]);
/** Runners of an installed package's program, whatever their argument. */
const PACKAGE_RUNNERS = new Set(["npx", "pnpx", "bunx"]);

const IMPORT_MAP = /<script\b[^>]*\btype\s*=\s*["']?importmap\b[^>]*>([\s\S]*?)<\/script>/gi;

/** A script runs a program that is neither the shell's nor the machine's: an installed package provides it. */
async function scriptsRunPackages(
  scripts: Readonly<Record<string, unknown>>,
  dependencies: readonly string[]
): Promise<boolean> {
  const provided = new Set(dependencies.map((name) => name.split("/").pop()!));
  for (const script of Object.values(scripts)) {
    if (typeof script !== "string" || !script.trim()) continue;
    const parse = parseShell(script);
    if (!parse.ok) return true;
    for (const unit of parse.units) {
      const program = unit.kind === "command" && commandOf(commandLineWords(unit.text))?.word;
      if (!program || SHELL_BUILTINS.has(program)) continue;
      if (PACKAGE_RUNNERS.has(program) || provided.has(program)) return true;
      if (!(await binaryOnPath(program))) return true;
    }
  }
  return false;
}

/** The names a page's import maps resolve themselves. */
function mappedNames(html: string): string[] {
  return [...html.matchAll(IMPORT_MAP)].flatMap((match) => {
    try {
      const map: unknown = JSON.parse(match[1] ?? "");
      return isRecord(map) && isRecord(map.imports) ? Object.keys(map.imports) : [];
    } catch (error) {
      noteSuppressedError("node-modules-need.importMap", error, "probe");
      return [];
    }
  });
}

/** `text` names the package in a string: `"three"`, `'three/addons/x.js'`. */
function loadsPackage(text: string, name: string): boolean {
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + 1)) {
    if (/["'`~]/.test(text.charAt(at - 1)) && /["'`/]/.test(text.charAt(at + name.length))) {
      return true;
    }
  }
  return false;
}

/** Whether something in the package at `root` resolves a declared dependency from `node_modules`. */
export async function needsInstalledPackages(
  root: string,
  pkg: PackageJsonShape
): Promise<boolean> {
  // The compiler resolves types from there, named nowhere in the sources.
  if (existsSync(path.join(root, "tsconfig.json"))) return true;
  const dependencies = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  if (await scriptsRunPackages(pkg.scripts ?? {}, dependencies)) return true;

  const { paths } = await findAuthoredFiles({
    workspaceRoot: root,
    limit: MAX_LOADING_FILES,
    filePattern: LOADING_FILE
  });
  if (paths.length >= MAX_LOADING_FILES) return true;
  const texts: string[] = [];
  const mapped = new Set<string>();
  for (const rel of paths) {
    if (MANIFEST_OR_LOCK.test(rel)) continue;
    const abs = workspaceScanPath(root, rel);
    const text = abs ? await readScannableText(abs) : null;
    if (text === null) return true;
    if (/\.html?$/i.test(rel)) for (const name of mappedNames(text)) mapped.add(name);
    texts.push(text.replace(IMPORT_MAP, ""));
  }
  const unmapped = dependencies.filter((name) => !mapped.has(name) && !mapped.has(`${name}/`));
  return texts.some(
    (text) => text.includes("node_modules/") || unmapped.some((name) => loadsPackage(text, name))
  );
}
