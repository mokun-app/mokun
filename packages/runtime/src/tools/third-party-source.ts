/**
 * Third-party source: files in a project that nobody working on it writes —
 * installed packages, vendored copies, generated code, minified bundles. The
 * scans that judge how code is written skip them and say so; whether a page
 * loads them is still checked by the scans that follow references.
 *
 * Three kinds of evidence, the cheapest first:
 *
 *  1. the project's own word: `linguist-vendored` / `linguist-generated` in
 *     `.gitattributes`, which also overrules everything below when unset;
 *  2. the path: folders a package manager or build tool fills in some language,
 *     and `vendor`-like folders at the top of the project;
 *  3. the file: a generator's header, a minified body, a published library's
 *     banner, or a package's own manifest or licence beside a vendored file.
 *
 * The names live in `third-party-names.ts`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { reduceMachineTextsSteps } from "../project-knowledge/project-knowledge-machine-text.js";
import { runSteps } from "../utils/cooperative-slice.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { hostGitBuffer } from "./host-git.js";
import {
  BUILD_OUTPUT_DIRS,
  DIRS_BESIDE_PROJECT_FILE,
  GENERATED_FILE_NAME,
  INSTALLED_TREE_MARKERS,
  LOOSE_VENDOR_DIR,
  MINIFIED_FILE_NAME,
  NUGET_PACKAGE,
  PACKAGE_MANAGER_DIRS,
  PACKAGE_ROOT_FILE,
  PUBLISHED_FILE_NAME,
  VENDOR_DIR
} from "./third-party-names.js";

export type ThirdPartyKind = "package" | "vendored" | "generated" | "minified";

export interface ThirdPartyFile {
  path: string;
  kind: ThirdPartyKind;
}

function segmentsOf(relPath: string): string[] {
  return relPath
    .replace(/\\/g, "/")
    .split("/")
    .filter((part) => part && part !== ".");
}

/** What the path alone proves; undefined when the file itself has to say. */
export function thirdPartyKindOfPath(relPath: string): ThirdPartyKind | undefined {
  const segments = segmentsOf(relPath);
  const file = segments.pop() ?? "";
  if (segments.some((dir) => PACKAGE_MANAGER_DIRS.has(dir))) return "package";
  if (NUGET_PACKAGE.test(relPath.replace(/\\/g, "/"))) return "package";
  if (segments[0] !== undefined && VENDOR_DIR.test(segments[0])) return "vendored";
  if (segments.some((dir) => BUILD_OUTPUT_DIRS.has(dir))) return "generated";
  if (segments.some((dir) => /\.(?:xc)?framework$/i.test(dir))) return "package";
  if (GENERATED_FILE_NAME.test(file)) return "generated";
  return MINIFIED_FILE_NAME.test(file) ? "minified" : undefined;
}

/** The names in a folder of the project, read once per classification. */
class FolderNames {
  private readonly names = new Map<string, readonly string[]>();

  constructor(private readonly root: string) {}

  of(relDir: string): readonly string[] {
    let names = this.names.get(relDir);
    if (!names) {
      names = this.read(relDir);
      this.names.set(relDir, names);
    }
    return names;
  }

  private read(relDir: string): readonly string[] {
    const abs = path.join(this.root, relDir);
    if (!existsSync(abs)) return [];
    try {
      return readdirSync(abs);
    } catch (error) {
      noteSuppressedError("third-party-source.readFolder", error, "probe");
      return [];
    }
  }
}

function holdsProjectFile(names: readonly string[], wanted: readonly string[]): boolean {
  return wanted.some((want) =>
    want.startsWith("*.")
      ? names.some((name) => name.endsWith(want.slice(1)))
      : names.includes(want)
  );
}

/** What the folders around the file prove: a tool's output folder, an installed tree, a vendored package. */
function thirdPartyKindOfFolders(
  relPath: string,
  folders: FolderNames
): ThirdPartyKind | undefined {
  const dirs = segmentsOf(relPath).slice(0, -1);
  let vendorDepth = -1;
  for (const [index, dir] of dirs.entries()) {
    const parent = dirs.slice(0, index).join("/");
    const own = dirs.slice(0, index + 1).join("/");
    const beside = Object.hasOwn(DIRS_BESIDE_PROJECT_FILE, dir)
      ? DIRS_BESIDE_PROJECT_FILE[dir]
      : undefined;
    if (beside && holdsProjectFile(folders.of(parent), beside)) return "package";
    if (holdsProjectFile(folders.of(own), INSTALLED_TREE_MARKERS)) return "package";
    if (vendorDepth < 0 && (VENDOR_DIR.test(dir) || LOOSE_VENDOR_DIR.test(dir))) {
      vendorDepth = index;
    } else if (vendorDepth >= 0 && folders.of(own).some((name) => PACKAGE_ROOT_FILE.test(name))) {
      // Below the vendor-like folder, a folder with its own manifest or licence is a package.
      return "vendored";
    }
  }
  return undefined;
}

/** The comment leaders of the languages scanned, at the start of a line. */
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*|#|--|;|%|<!--|'|\(\*|\{-|"""|@?rem\b)/i;
/** Lines that stand above a header comment without ending it. */
const HEADER_PREAMBLE =
  /^\s*(?:<\?(?:php|xml)\b.*|#!.*|(['"])use strict\1;?|package\s+[\w.]+;?|\*\/|\s*)$/i;

/**
 * Header lines read for a generator's mark. Go's own tools accept the mark
 * anywhere above the package clause; licence texts above it run to about 30 lines.
 * @provenance external
 */
const HEADER_MAX_LINES = 40;

/**
 * What generators write into their output, in English whatever the user's
 * language: `@generated` (Buck, Relay, Cargo), .NET's `<auto-generated>`, and a
 * comment that opens with the statement that a machine wrote the file. A bare
 * `Generated by …` does not count: assistants sign ordinary source with it.
 */
const GENERATOR_MARK =
  /@generated\b|<auto-?generated\b|^\W*(?:this\s+(?:\w+\s+){0,3}(?:is|was|has been)\s+)?(?:an? )?(?:auto(?:matically)?|machine)[- ]?generated\b|^\W*this is an? generated file\b/i;
/** Generators that sign with a bare `Generated by <name>` (GitHub Linguist's `generated.rb`). */
const NAMED_GENERATOR =
  /\bgenerated by (?:the (?:protocol buffer compiler|grpc)|coffeescript|peg\.js|jison|cython|haxe|xtest|racc|jflex|jooq|roxygen2|pkgdown|doxygen|thrift compiler|protoc-gen-[\w-]+|swig)\b/i;
/** `GENERATED CODE - DO NOT MODIFY BY HAND`, Go's `Code generated … DO NOT EDIT.`: both halves, in either order. */
const KEEP_OUT_MARK = /\bdo not (?:edit|modify)\b/i;
const GENERATED_WORD = /\b(?:auto)?generated\b/i;

/** The comment lines above the first line of code. */
function headerLines(text: string): string[] {
  const lines: string[] = [];
  let inBlock = false;
  for (const line of text.split("\n", HEADER_MAX_LINES)) {
    if (!inBlock && !COMMENT_LINE.test(line) && !HEADER_PREAMBLE.test(line)) break;
    const opened = line.lastIndexOf("/*");
    const closed = line.lastIndexOf("*/");
    if (opened > closed) inBlock = true;
    else if (closed >= 0) inBlock = false;
    lines.push(line);
  }
  return lines;
}

/** A banner publishers keep through minification, naming a licence or a release. */
const PRESERVED_BANNER =
  /\/\*!|@licen[cs]e\b|@preserve\b|@licstart\b|\bhttps?:\/\/\S+[^\n]*\bcopyright\b/i;
const RELEASE_NUMBER = /\bv?\d+\.\d+\.\d+\b/;

/**
 * What the text itself proves. A banner alone is no proof, since teams put
 * licence banners on their own files: it needs a release number in it, a
 * publisher's file name, or a `vendor`-like folder around it.
 */
export function thirdPartyKindOfText(relPath: string, text: string): ThirdPartyKind | undefined {
  const header = headerLines(text);
  const banner = header.join("\n");
  if (
    header.some((line) => GENERATOR_MARK.test(line) || NAMED_GENERATOR.test(line)) ||
    (KEEP_OUT_MARK.test(banner) && GENERATED_WORD.test(banner))
  ) {
    return "generated";
  }
  if (
    PRESERVED_BANNER.test(banner) &&
    (RELEASE_NUMBER.test(banner) ||
      PUBLISHED_FILE_NAME.test(relPath) ||
      segmentsOf(relPath)
        .slice(0, -1)
        .some((dir) => VENDOR_DIR.test(dir)))
  ) {
    return "vendored";
  }
  const machine = runSteps(reduceMachineTextsSteps([text]));
  return machine.verdict?.kind === "minified" && machine.share >= MINIFIED_FILE_SHARE
    ? "minified"
    : undefined;
}

/**
 * Share of the text inside minified lines from which the whole file is a
 * bundle. 204 `*.min.js` of npm packages: median 0.995, lower quartile 0.978
 * (the rest carries the name or a banner); 418 hand- or model-written scripts:
 * at most 0.71, a game packed into long lines.
 * @provenance measured
 */
const MINIFIED_FILE_SHARE = 0.9;

/** The attributes GitHub reads for the same question, so a project says it once. */
const PROJECT_ATTRIBUTES: Readonly<Record<string, ThirdPartyKind>> = {
  "linguist-vendored": "vendored",
  "linguist-generated": "generated"
};

/**
 * Output of one attribute question; a scan asks about a few hundred paths.
 * @provenance cap
 */
const ATTRIBUTE_ANSWER_MAX_BYTES = 4 * 1024 * 1024;

/** Whether the project sorts its own files at its root, so no folder may be left out unasked. */
export function projectSortsItsFiles(workspaceRoot: string): boolean {
  const file = path.join(workspaceRoot, ".gitattributes");
  if (!existsSync(file)) return false;
  try {
    return readFileSync(file, "utf8").includes("linguist-");
  } catch (error) {
    noteSuppressedError("third-party-source.readAttributes", error, "probe");
    return false;
  }
}

/**
 * What `.gitattributes` says per path: a kind, or `null` for a path the project
 * declares its own (`-linguist-vendored`). Empty outside a git work tree.
 */
async function projectDeclarations(
  workspaceRoot: string,
  relPaths: readonly string[]
): Promise<Map<string, ThirdPartyKind | null>> {
  const declared = new Map<string, ThirdPartyKind | null>();
  // git refuses the whole question over one path outside the repository.
  const asked = relPaths.filter((rel) => !path.isAbsolute(rel) && !rel.startsWith("../"));
  if (asked.length === 0) return declared;
  let answer = "";
  try {
    const run = hostGitBuffer(["check-attr", "-z", "--stdin", ...Object.keys(PROJECT_ATTRIBUTES)], {
      cwd: workspaceRoot,
      maxBuffer: ATTRIBUTE_ANSWER_MAX_BYTES
    });
    run.child.stdin?.on("error", (error) =>
      noteSuppressedError("third-party-source.attributeInput", error, "probe")
    );
    run.child.stdin?.end(asked.map((rel) => `${rel}\0`).join(""));
    answer = (await run).stdout.toString("utf8");
  } catch (error) {
    // Not a git work tree, or no git: nothing is declared.
    noteSuppressedError("third-party-source.projectDeclarations", error, "probe");
  }
  const fields = answer.split("\0");
  for (let at = 0; at + 2 < fields.length; at += 3) {
    const [rel, attribute, value] = fields.slice(at, at + 3) as [string, string, string];
    const kind = PROJECT_ATTRIBUTES[attribute];
    if (!kind || value === "unspecified") continue;
    if (value === "unset" || value === "false") {
      if (!declared.has(rel)) declared.set(rel, null);
    } else declared.set(rel, kind);
  }
  return declared;
}

export interface AuthoredSplit {
  authored: string[];
  thirdParty: ThirdPartyFile[];
}

/**
 * Sorts candidate files of a scan into the project's own and third-party ones,
 * keeping their order, until `limit` own files are found. `readText` returns
 * null for a file that cannot be read; such a file stays a candidate.
 */
export async function splitAuthoredFiles(options: {
  workspaceRoot: string;
  relPaths: readonly string[];
  limit: number;
  readText: (relPath: string) => Promise<string | null>;
}): Promise<AuthoredSplit> {
  const { workspaceRoot, relPaths, limit, readText } = options;
  const declared = await projectDeclarations(workspaceRoot, relPaths);
  const folders = new FolderNames(workspaceRoot);
  const split: AuthoredSplit = { authored: [], thirdParty: [] };
  for (const rel of relPaths) {
    if (split.authored.length >= limit) break;
    let kind = declared.get(rel);
    if (kind === undefined) {
      kind = thirdPartyKindOfPath(rel) ?? thirdPartyKindOfFolders(rel, folders) ?? null;
      if (kind === null) {
        const text = await readText(rel);
        kind = text === null ? null : (thirdPartyKindOfText(rel, text) ?? null);
      }
    }
    if (kind) split.thirdParty.push({ path: rel, kind });
    else split.authored.push(rel);
  }
  return split;
}

/** Third-party paths a scan result names before it counts the rest. @provenance cap */
const NAMED_THIRD_PARTY_FILES = 5;

/** The part of a scan result that says which files were not judged; empty when all were. */
export function notJudgedField(thirdParty: readonly ThirdPartyFile[]): {
  not_judged?: { count: number; reason: string; files: string[] };
} {
  if (thirdParty.length === 0) return {};
  return {
    not_judged: {
      count: thirdParty.length,
      reason:
        "Not this project's own code (third-party, generated or minified). `linguist-vendored` / `linguist-generated` in `.gitattributes` overrides the sorting.",
      files: thirdParty
        .slice(0, NAMED_THIRD_PARTY_FILES)
        .map((file) => `${file.path} (${file.kind})`)
    }
  };
}
