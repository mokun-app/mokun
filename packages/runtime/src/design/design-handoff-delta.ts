import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * What a hand-off folder holds, file by file, and what differs between two of
 * them: the delta a repeated hand-off of the same design to the same code
 * folder reports in `HANDOFF.md`. The previous hand-off is read from the
 * folder itself before it is replaced — no manifest to keep in step with it,
 * and a hand-off from an earlier build compares the same way. Pages and design
 * system are told apart by path only (`pages/<folder>/…` or not).
 */

/** Files a hand-off folder owns itself: the document and the project marker. */
const OWN_FILES = new Set(["HANDOFF.md", ".project"]);

/**
 * Files compared per hand-off; past it the rest are not tracked (a hand-off is a few pages and a design system, not a build).
 * @provenance cap
 */
const MAX_TRACKED_FILES = 5000;

/**
 * Entries one delta section lists before it says how many more there are.
 * @provenance cap
 */
const MAX_LISTED_ENTRIES = 40;

/** `/`-separated path relative to the hand-off folder → content hash. */
export type HandoffFiles = ReadonlyMap<string, string>;

export interface HandoffDelta {
  added: string[];
  changed: string[];
  removed: string[];
}

function fileHash(abs: string): string {
  const stat = lstatSync(abs);
  const hash = createHash("sha256");
  if (stat.isSymbolicLink()) return hash.update(`link\0${readlinkSync(abs)}`).digest("hex");
  return hash.update(readFileSync(abs)).digest("hex");
}

/** The files of a hand-off folder (its own document, marker and every `.mokun/` left out); empty when it does not exist. */
export function handoffFiles(dir: string): HandoffFiles {
  const files = new Map<string, string>();
  const visit = (current: string, rel: string): void => {
    let entries: Array<{ name: string; isDirectory: boolean }>;
    try {
      entries = readdirSync(current, { withFileTypes: true })
        .map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (error) {
      noteSuppressedError("design-handoff-delta.read", error, "probe");
      return;
    }
    for (const { name, isDirectory } of entries) {
      const entryRel = rel ? `${rel}/${name}` : name;
      if (name === ".mokun" || (!rel && OWN_FILES.has(name))) continue;
      if (isDirectory) visit(path.join(current, name), entryRel);
      else if (files.size < MAX_TRACKED_FILES)
        files.set(entryRel, fileHash(path.join(current, name)));
    }
  };
  visit(dir, "");
  return files;
}

/** What differs from `previous` to `next`, paths sorted. */
export function diffHandoffFiles(previous: HandoffFiles, next: HandoffFiles): HandoffDelta {
  const changed: string[] = [];
  const added: string[] = [];
  for (const [file, hash] of next) {
    const before = previous.get(file);
    if (before === undefined) added.push(file);
    else if (before !== hash) changed.push(file);
  }
  const removed = [...previous.keys()].filter((file) => !next.has(file));
  return { added: added.sort(), changed: changed.sort(), removed: removed.sort() };
}

export const deltaIsEmpty = (delta: HandoffDelta): boolean =>
  delta.added.length + delta.changed.length + delta.removed.length === 0;

/** The page folder a path sits in (`pages/<folder>`), or null for a design-system file. */
function pageFolder(file: string): string | null {
  const [top, folder] = file.split("/");
  return top === "pages" && folder ? `pages/${folder}` : null;
}

/**
 * Paths as the delta lists them: a page folder that is wholly new (or wholly
 * gone) is one entry, `pages/<folder>/`; every other path stays a file.
 * `other` is the side the paths are missing from.
 */
function collapseFolders(paths: readonly string[], other: HandoffFiles): string[] {
  const entries = new Set<string>();
  const present = new Set([...other.keys()].flatMap((file) => pageFolder(file) ?? []));
  for (const file of paths) {
    const folder = pageFolder(file);
    entries.add(folder && !present.has(folder) ? `${folder}/` : file);
  }
  return [...entries];
}

function listed(entries: readonly string[]): string {
  const shown = entries.slice(0, MAX_LISTED_ENTRIES).map((entry) => `\`${entry}\``);
  const more = entries.length - shown.length;
  return `${shown.join(", ")}${more > 0 ? `, and ${more} more` : ""}`;
}

/** The lines of one area (pages or design system) of the delta; empty when nothing in it changed. */
export function deltaAreaLines(
  title: string,
  inArea: (file: string) => boolean,
  delta: HandoffDelta,
  sides: { previous: HandoffFiles; next: HandoffFiles }
): string[] {
  const of = (paths: readonly string[]) => paths.filter(inArea);
  const lines: Array<[string, string[]]> = [
    ["Added", collapseFolders(of(delta.added), sides.previous)],
    ["Changed", of(delta.changed)],
    ["Removed", collapseFolders(of(delta.removed), sides.next)]
  ];
  const body = lines.filter(([, entries]) => entries.length > 0);
  return body.length === 0
    ? []
    : [`${title}:`, ...body.map(([label, entries]) => `- ${label}: ${listed(entries)}`)];
}

/** Pages are the files under `pages/`; everything else is the design system. */
export const isPageFile = (file: string): boolean => pageFolder(file) !== null;
