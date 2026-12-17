/**
 * Sidecar spec store for incremental Office files.
 *
 * docx/pptx libraries are write-oriented; exceljs-family libs can load workbooks but a
 * sidecar keeps all three formats on one mutate path: create writes the
 * artifact + its spec, append/patch load the spec, merge, re-render.
 * The spec lives in the hidden `.mokun/specs/` beside the file (the layout of
 * dashboard and whiteboard specs), so file lists show only the deliverable.
 */

import { createHash } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { storedJsonIdentity } from "../utils/canonical-json.js";
import { validateSandbox } from "./workspace-write/guards.js";
import {
  openHarnessOwnedDir,
  openHarnessOwnedDirSync,
  readHarnessOwnedTextBeside
} from "./workspace-write/harness-fs.js";
import { writeFileAtomic, writeFileAtomicAsync } from "../utils/atomic-write.js";
import type { OfficeDroppedItem, OfficeDroppedKind } from "./office-dropped.js";
import { coerceArray } from "./office-table-normalize.js";
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type OfficeSidecarKind = "docx" | "xlsx" | "pptx";

export interface OfficeSidecar<TSpec> {
  kind: OfficeSidecarKind;
  spec: TSpec;
  updatedAt: string;
  /** sha256 of the file this spec rendered — any later edit (edit_document, Word) changes it. */
  artifactSha256?: string;
}

export function officeSidecarPath(artifactAbsPath: string): string {
  return path.join(
    path.dirname(artifactAbsPath),
    ".mokun",
    "specs",
    `${path.basename(artifactAbsPath)}.office.json`
  );
}

/** Visible `<file>.spec.json` neighbour of files created before `.mokun/specs/` — read, then retired on the next save. */
function legacyOfficeSidecarPath(artifactAbsPath: string): string {
  return `${artifactAbsPath}.spec.json`;
}

function readSidecarFile<TSpec>(
  sidecarAbsPath: string,
  artifactAbsPath: string
): OfficeSidecar<TSpec> | null {
  try {
    const raw = readHarnessOwnedTextBeside(sidecarAbsPath, path.dirname(artifactAbsPath));
    if (raw === null) return null;
    const parsed = JSON.parse(raw) as OfficeSidecar<TSpec>;
    if (!parsed || typeof parsed !== "object" || !parsed.spec) return null;
    return parsed;
  } catch (error) {
    noteSuppressedError("office-sidecar.readSidecarFile", error, "probe");
    return null;
  }
}

/**
 * Move a visible `<file>.spec.json` neighbour to `.mokun/specs/`, keeping its
 * content. A neighbour that is not a readable spec, or whose target already
 * exists, is left where it is.
 */
export function moveLegacyOfficeSidecar(artifactAbsPath: string): "moved" | "kept" | "unreadable" {
  const target = officeSidecarPath(artifactAbsPath);
  if (existsSync(target)) return "kept";
  const legacy = legacyOfficeSidecarPath(artifactAbsPath);
  const sidecar = readSidecarFile<unknown>(legacy, artifactAbsPath);
  if (!sidecar) return "unreadable";
  const specsDir = path.dirname(target);
  const harnessDir = path.dirname(specsDir);
  openHarnessOwnedDirSync(
    path.dirname(harnessDir),
    path.join(path.basename(harnessDir), path.basename(specsDir))
  );
  writeFileAtomic(target, JSON.stringify(sidecar, null, 2));
  rmSync(legacy, { force: true });
  return "moved";
}

/**
 * `sidecarAbsPath` overrides the default `.mokun/specs/` location — outputs
 * in a user's working folder keep their sidecar in the chat store instead
 * (`resolveDeliverableFileTarget`).
 */
export function readOfficeSidecar<TSpec>(
  artifactAbsPath: string,
  sidecarAbsPath: string = officeSidecarPath(artifactAbsPath)
): Promise<OfficeSidecar<TSpec> | null> {
  return Promise.resolve(
    readSidecarFile<TSpec>(sidecarAbsPath, artifactAbsPath) ??
      readSidecarFile<TSpec>(legacyOfficeSidecarPath(artifactAbsPath), artifactAbsPath)
  );
}

async function writeOfficeSidecar<TSpec>(
  artifactAbsPath: string,
  kind: OfficeSidecarKind,
  spec: TSpec,
  sidecarAbsPath: string = officeSidecarPath(artifactAbsPath)
): Promise<void> {
  const artifactSha256 = await fileSha256(artifactAbsPath);
  const sidecar: OfficeSidecar<TSpec> = {
    kind,
    spec,
    updatedAt: new Date().toISOString(),
    ...(artifactSha256 ? { artifactSha256 } : {})
  };
  // A sidecar kept beside its file must not leave that folder through a planted link.
  if (sidecarAbsPath.startsWith(path.dirname(artifactAbsPath) + path.sep)) {
    validateSandbox(path.dirname(artifactAbsPath), sidecarAbsPath);
  }
  const specsDir = path.dirname(sidecarAbsPath);
  const harnessDir = path.dirname(specsDir);
  await openHarnessOwnedDir(
    path.dirname(harnessDir),
    path.join(path.basename(harnessDir), path.basename(specsDir))
  );
  await writeFileAtomicAsync(sidecarAbsPath, JSON.stringify(sidecar, null, 2), { durable: false });
}

export interface OfficeSidecarTarget {
  abs: string;
  sidecarAbs: string;
  sidecarCheckpointPath: string;
}

/**
 * The file before a render, as its spec knows it — read BEFORE the write.
 * `rendered` is the spec the file on disk was built from; absent when there is
 * no file or spec, or the file changed after it rendered (then the same spec
 * rendered again does change the file).
 */
export interface OfficeRenderBaseline {
  rendered?: { kind: OfficeSidecarKind; spec: unknown };
  editedSinceRender: boolean;
}

export async function readOfficeRenderBaseline(target: {
  abs: string;
  sidecarAbs?: string;
}): Promise<OfficeRenderBaseline> {
  const sidecar = await readOfficeSidecar<unknown>(target.abs, target.sidecarAbs);
  if (!sidecar || !existsSync(target.abs)) return { editedSinceRender: false };
  if (!(await officeFileMatchesSidecar(target.abs, sidecar))) return { editedSinceRender: true };
  return { rendered: { kind: sidecar.kind, spec: sidecar.spec }, editedSinceRender: false };
}

/**
 * The one save path of the Office creators: checkpoint, write, and retire a
 * legacy `<file>.spec.json` neighbour (checkpointed, so /rewind brings it back).
 * `unchanged`: the spec equals the one the file was built from (`baseline`) —
 * the re-render wrote new bytes (zip timestamps) but no new content.
 */
export async function saveOfficeSidecar<TSpec>(
  target: OfficeSidecarTarget,
  kind: OfficeSidecarKind,
  spec: TSpec,
  checkpoints?: { recordBeforeWrite(filePath: string): unknown },
  baseline?: OfficeRenderBaseline
): Promise<{ unchanged: boolean }> {
  const rendered = baseline?.rendered;
  const unchanged =
    rendered?.kind === kind && storedJsonIdentity(rendered.spec) === storedJsonIdentity(spec);
  checkpoints?.recordBeforeWrite(target.sidecarCheckpointPath);
  await writeOfficeSidecar(target.abs, kind, spec, target.sidecarAbs);
  const legacy = legacyOfficeSidecarPath(target.abs);
  if (legacy !== target.sidecarAbs && existsSync(legacy)) {
    checkpoints?.recordBeforeWrite(legacy);
    await rm(legacy, { force: true });
  }
  return { unchanged };
}

async function fileSha256(filePath: string): Promise<string | null> {
  try {
    return createHash("sha256")
      .update(await readFile(filePath))
      .digest("hex");
  } catch (error) {
    noteSuppressedError("office-sidecar.fileSha256", error, "probe");
    return null;
  }
}

/** Sidecars written before `artifactSha256` existed: the file may be this much newer. */
const LEGACY_FRESH_SLACK_MS = 5_000;

/**
 * Whether the file is still exactly what its spec rendered. A spec re-render
 * (append, patch, the HTML twin) of a file edited since would silently drop
 * those edits — the one freshness owner for every sidecar consumer.
 */
export async function officeFileMatchesSidecar(
  artifactAbsPath: string,
  sidecar: OfficeSidecar<unknown>
): Promise<boolean> {
  let mtimeMs: number;
  try {
    mtimeMs = (await stat(artifactAbsPath)).mtimeMs;
  } catch (error) {
    noteSuppressedError("office-sidecar.officeFileMatchesSidecar", error, "probe");
    return true; // No file: a re-render loses nothing.
  }
  if (sidecar.artifactSha256) return (await fileSha256(artifactAbsPath)) === sidecar.artifactSha256;
  return mtimeMs <= Date.parse(sidecar.updatedAt) + LEGACY_FRESH_SLACK_MS;
}

/**
 * The spec an append/patch builds on — or why it cannot: no spec, or the file
 * changed after the spec rendered it (re-rendering would lose that change).
 */
export async function readMutableOfficeSidecar<TSpec>(
  target: { abs: string; rel: string; sidecarAbs?: string },
  kind: OfficeSidecarKind,
  toolName: string
): Promise<{ sidecar: OfficeSidecar<TSpec> } | { error: string }> {
  const sidecar = await readOfficeSidecar<TSpec>(target.abs, target.sidecarAbs);
  if (!sidecar || sidecar.kind !== kind)
    return { error: missingSidecarError(target.rel, toolName) };
  if (!(await officeFileMatchesSidecar(target.abs, sidecar))) {
    return {
      error:
        `${target.rel} was changed after ${toolName} wrote it (a later edit, or outside Mokun); append/patch rebuilds it ` +
        `from the older spec and would lose that change. Edit the file in place, or rebuild it whole with mode "create".`
    };
  }
  return { sidecar };
}

/**
 * Note for a `create` that replaces a Mokun-created file edited since — the
 * replacement is legitimate (a checkpoint keeps the old one), but the model
 * must know the later edits are not in the new file.
 */
export function replacedEditsNote(baseline: OfficeRenderBaseline): string {
  if (!baseline.editedSinceRender) return "";
  return "This replaced a version with changes made after it was created (a later edit, or outside Mokun); those changes are not in the new file — Undo restores the previous version.";
}

export type OfficeMutateMode = "create" | "append" | "patch";

const patchEntries = (args: Record<string, unknown>): unknown[] =>
  coerceArray(args.patch ?? args.patches);

/** The whole item list a renderer call sends: `slides` or `blocks`. */
const fullItems = (args: Record<string, unknown>): unknown[] =>
  coerceArray(args.slides ?? args.blocks);

/**
 * The mode an Office renderer call runs in. An explicit mode wins. A call that
 * names no mode but sends patch entries and no item list is a patch: read as a
 * new file it would fail with "needs at least one slide" although the call is
 * unambiguous. One that sends the whole item list creates the file, whatever
 * patch entries ride along (`unappliedPatchNote` reports them).
 */
export function resolveOfficeMode(raw: unknown, args?: Record<string, unknown>): OfficeMutateMode {
  if (raw === "append" || raw === "patch") return raw;
  const unnamed = raw === undefined || raw === null || (typeof raw === "string" && !raw.trim());
  if (unnamed && args && patchEntries(args).length > 0 && fullItems(args).length === 0) {
    return "patch";
  }
  return "create";
}

/** Patch entries a `create` did not apply, said so in the result; "" when there are none. */
export function unappliedPatchNote(mode: OfficeMutateMode, args: Record<string, unknown>): string {
  const count = patchEntries(args).length;
  if (mode !== "create" || count === 0) return "";
  return `${count} patch entr${count === 1 ? "y was" : "ies were"} not applied: a call with the whole item list creates the file from it. To change a file Mokun made, send patch alone with mode "patch".`;
}

export function officePatchInsert(raw: unknown): "before" | "after" | undefined {
  return raw === "before" || raw === "after" ? raw : undefined;
}

export function missingSidecarError(relPath: string, toolName: string): string {
  return (
    `${toolName} mode append/patch needs the spec Mokun saved when it created ${relPath}; ` +
    `this file has none (it was not created by ${toolName}, or its spec was removed). ` +
    `Recreate the file, or pass the full spec with mode "create".`
  );
}

export interface OfficeIndexPatch<T> {
  index: number;
  delete?: boolean;
  item?: T;
  insert?: "before" | "after";
  /**
   * How a replacing `item` lands on the item it replaces. Default: its own
   * fields over the old item's (`overlayIndexedItem`), so "retitle slide 2"
   * keeps the slide's bullets. A tool whose items change kind passes its own.
   */
  merge?: (previous: T) => T;
}

/** One patch that landed, named by the item it hit (so a wrong index shows in the result). */
export interface OfficePatchApplied {
  index: number;
  action: "deleted" | "replaced" | "inserted";
  /** The item's inventory preview: the one hit (deleted / replaced) or the one added. */
  preview?: string;
}

export interface IndexedPatchResult<T> {
  items: T[];
  /** Patches that could not apply — reported to the model, never skipped silently. */
  dropped: OfficeDroppedItem[];
  /** Patches that applied, in index order. */
  applied: OfficePatchApplied[];
}

/** Result field + message sentence for the patches that applied; empty when none did. */
export function appliedPatchReport(
  applied: readonly OfficePatchApplied[],
  kind: OfficeDroppedKind
): { fields: { applied?: OfficePatchApplied[] }; sentence: string } {
  if (applied.length === 0) return { fields: {}, sentence: "" };
  return {
    fields: { applied: [...applied] },
    sentence: ` Changed (inventory index): ${describeAppliedPatches(applied, kind)}.`
  };
}

/** `deleted slide 2 "Anhang"; replaced slide 1 "Markt"` — inventory indices, as sent. */
export function describeAppliedPatches(
  applied: readonly OfficePatchApplied[],
  kind: OfficeDroppedKind
): string {
  return applied
    .map((entry) => {
      const name = entry.preview ? ` "${entry.preview}"` : "";
      return `${entry.action} ${kind} ${entry.index}${name}`;
    })
    .join("; ");
}

/** The patch's fields over the previous item's; a non-object item replaces. */
export function overlayIndexedItem<T>(previous: T, item: T): T {
  return isRecord(previous) && isRecord(item) ? ({ ...previous, ...item } as T) : item;
}

/**
 * Patch list items by index: replace (merging into the old item), delete, or
 * insert before/after. High indices first so deletes do not shift later
 * targets; same-index inserts keep caller order. Indices refer to the
 * inventory the model was shown.
 */
export function applyIndexedPatch<T>(
  existing: T[],
  patches: Array<OfficeIndexPatch<T>>,
  kind: OfficeDroppedKind,
  /** The tool's inventory preview of one item; names each applied patch. */
  preview?: (item: T) => string | undefined
): IndexedPatchResult<T> {
  const next = existing.slice();
  const dropped: OfficeDroppedItem[] = [];
  const applied: OfficePatchApplied[] = [];
  const named = (item: T | undefined): { preview?: string } => {
    const text = item !== undefined ? preview?.(item)?.trim() : undefined;
    return text ? { preview: text } : {};
  };
  const last = existing.length - 1;
  const ordered = patches
    .map((patch, order) => ({ ...patch, order }))
    .sort((a, b) => b.index - a.index || b.order - a.order);
  for (const patch of ordered) {
    if (!Number.isInteger(patch.index) || patch.index < 0) {
      dropped.push({
        index: patch.order,
        kind,
        reason: `patch ${patch.order + 1} has no index — use inventory[].index (0–${last})`
      });
      continue;
    }
    if (patch.index >= next.length) {
      dropped.push({
        index: patch.index,
        kind,
        reason: `patch index ${patch.index} is past the last ${kind} (inventory 0–${last}); use mode "append" to add at the end`
      });
      continue;
    }
    if (patch.delete) {
      applied.push({ index: patch.index, action: "deleted", ...named(next[patch.index]) });
      next.splice(patch.index, 1);
      continue;
    }
    if (patch.item === undefined) {
      dropped.push({
        index: patch.index,
        kind,
        reason: `patch at index ${patch.index} carries no readable ${kind} — nothing changed there`
      });
      continue;
    }
    if (patch.insert) {
      const at = patch.insert === "after" ? patch.index + 1 : patch.index;
      next.splice(at, 0, patch.item);
      applied.push({ index: patch.index, action: "inserted", ...named(patch.item) });
      continue;
    }
    applied.push({ index: patch.index, action: "replaced", ...named(next[patch.index]) });
    next[patch.index] = patch.merge
      ? patch.merge(next[patch.index]!)
      : overlayIndexedItem(next[patch.index]!, patch.item);
  }
  applied.sort((a, b) => a.index - b.index);
  return { items: next, dropped, applied };
}
