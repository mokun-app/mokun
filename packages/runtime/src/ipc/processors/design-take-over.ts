/**
 * Taking over a newer version of a copied page (`previewTakeOver`, `takeOver`):
 * the three-way merge per element of `design/design-merge3.ts` between the page
 * the copy started from (its stored base), the copy as it is and the source as
 * it is. Only HTML pages of a chat's `artifacts/` or a project `library/` are
 * merged — code is not HTML, a code mockup is no copy. The result is ONE new
 * version of the page written through the Design tab's checkpointed write
 * (`design-page-edit.ts` `writeDesignPage`), so the page's undo takes it back;
 * the copy is then current: its lineage base and the page's base snapshot are
 * refreshed (`design-unit-copy.ts` `refreshCopyBase`). Failures are typed
 * (`designFailure`), never thrown.
 */

import { readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { loadCopiesIndex } from "../../chat/artifact-copies-index.js";
import { copySource } from "../../chat/artifact-lineage-facts.js";
import { pageCopy, type PageCopy } from "../../tools/artifact/artifact-lineage-entries.js";
import { readBasePage } from "../../chat/design-unit-base.js";
import { refreshCopyBase } from "../../chat/design-unit-copy.js";
import { designFailure, type DesignFailure } from "../../design/design-error.js";
import { mergePages, type MergeResult } from "../../design/design-merge3.js";
import type { Resolution } from "../../design/design-merge3-changes.js";
import { runSerialized } from "../../utils/keyed-serial.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";
import {
  isHtmlRef,
  modifiedSince,
  resolveDesignPage,
  writeDesignPage,
  type DesignPage
} from "./design-page-access.js";

const handled = (result: unknown): IpcActionResult => ({ handled: true, result });

/**
 * Most changes one preview lists (a page of dozens of changes is already a rewrite; the counts stay exact).
 * @provenance cap
 */
const MAX_LISTED_CHANGES = 500;

/**
 * Most per-element resolutions one request carries.
 * @provenance cap
 */
const MAX_RESOLUTIONS = 2000;

const CHOICES = ["theirs", "ours", "both"] as const;
type Choice = (typeof CHOICES)[number];

interface Inputs {
  page: DesignPage;
  copy: PageCopy;
  source: { root: string; unit: string };
  ours: string;
  theirs: string;
  merge: MergeResult;
}

/** The source page that `rel` (a page inside the copy) is a copy of; null when it would leave the source root. */
function sourcePageFile(source: { root: string; unit: string }, rel: string): string | null {
  const unit = path.join(source.root, ...source.unit.split("/"));
  const abs = /\.html?$/i.test(source.unit) ? unit : path.join(unit, ...rel.split("/"));
  const inside = path.relative(source.root, abs);
  return inside && !inside.startsWith("..") && !path.isAbsolute(inside) ? abs : null;
}

async function readInputs(
  deps: Pick<IpcServerDeps, "resolveChatProjectRoots">,
  sessionId: string,
  ref: string
): Promise<Inputs | DesignFailure> {
  let page: DesignPage;
  try {
    page = resolveDesignPage(deps, sessionId, ref);
  } catch {
    return designFailure("page_not_found");
  }
  const copy = pageCopy(page, sessionId);
  if (!copy) return designFailure("not_a_copy");
  const source = copySource(loadCopiesIndex(), copy.copyRoot, copy.lineage, page.projectRoot);
  const file = source && sourcePageFile(source, copy.rel);
  if (!source || !file) return designFailure("source_gone");
  let ours: string;
  let theirs: string;
  try {
    ours = await readFile(page.abs, "utf8");
  } catch {
    return designFailure("page_not_found");
  }
  try {
    theirs = readFileSync(file, "utf8");
  } catch (error) {
    noteSuppressedError("design-take-over.source", error, "probe");
    return designFailure("source_gone");
  }
  try {
    const merge = mergePages(readBasePage(copy.copyRoot, copy.rel), ours, theirs);
    return { page, copy, source, ours, theirs, merge };
  } catch (error) {
    noteSuppressedError("design-take-over.merge", error, "best-effort");
    return designFailure("save_failed");
  }
}

const isFailure = (value: Inputs | DesignFailure): value is DesignFailure => "success" in value;

/**
 * `previewTakeOver` — what a take-over would do: the elements the source
 * changed (`theirs`), the copy's own changes it keeps (`ours`) and the ones both
 * changed (`both`, which the user decides). Nothing is written.
 */
export async function previewTakeOver(
  deps: Pick<IpcServerDeps, "resolveChatProjectRoots" | "store">,
  params: unknown
): Promise<IpcActionResult> {
  const args = isRecord(params) ? params : {};
  if (!isHtmlRef(args.ref)) return handled(designFailure("invalid_params"));
  const inputs = await readInputs(deps, deps.store.getState().sessionId, args.ref);
  if (isFailure(inputs)) return handled(inputs);
  const { merge, page, copy } = inputs;
  return handled({
    success: true,
    changes: merge.changes.slice(0, MAX_LISTED_CHANGES),
    truncated: merge.changes.length > MAX_LISTED_CHANGES,
    counts: merge.counts,
    conflicts: merge.counts.both > 0,
    twoWay: merge.twoWay,
    upToDate: merge.changes.length === 0 && inputs.ours === inputs.theirs,
    lineage: copy.lineage,
    modifiedAtMs: statSync(page.abs).mtimeMs
  });
}

function parseResolutions(raw: unknown): Record<string, Resolution> | null {
  if (raw === undefined) return {};
  if (!isRecord(raw)) return null;
  const entries = Object.entries(raw);
  if (entries.length > MAX_RESOLUTIONS) return null;
  if (!entries.every(([, value]) => value === "theirs" || value === "ours")) return null;
  return Object.fromEntries(entries) as Record<string, Resolution>;
}

/** A sibling variant name in the page's folder: `<name>-update.html`, then `-update-2`, … */
function variantTarget(page: DesignPage): { abs: string; ref: string } {
  const stem = path.basename(page.abs).replace(/\.html?$/i, "");
  for (let n = 1; ; n += 1) {
    const name = `${stem}-update${n > 1 ? `-${n}` : ""}.html`;
    const abs = path.join(path.dirname(page.abs), name);
    try {
      statSync(abs);
    } catch {
      return { abs, ref: `${path.posix.dirname(page.ref)}/${name}` };
    }
  }
}

/**
 * `takeOver` — `theirs`: the merge, conflicts resolved per element by
 * `resolutions` (the rest to theirs); `ours`: keep the page, take nothing;
 * `both`: the merge with the rest of the conflicts kept as ours, and the
 * source page as it is written next to it as a sibling variant. The copy is
 * current afterwards. `expectedModifiedAtMs` (the page as the client last saw
 * it) refuses with `stale` when it changed since. Nothing is written while the
 * chat is running.
 */
export async function takeOver(
  deps: Pick<
    IpcServerDeps,
    "checkpointManager" | "notifyWorkspaceFilesChanged" | "resolveChatProjectRoots" | "store"
  >,
  params: unknown
): Promise<IpcActionResult> {
  const args = isRecord(params) ? params : {};
  const choice = CHOICES.find((candidate): candidate is Choice => candidate === args.choice);
  const resolutions = parseResolutions(args.resolutions);
  if (!isHtmlRef(args.ref) || !choice || !resolutions) {
    return handled(designFailure("invalid_params"));
  }
  const sessionId = deps.store.getState().sessionId;
  const expected =
    typeof args.expectedModifiedAtMs === "number" ? args.expectedModifiedAtMs : undefined;
  const ref = args.ref;
  return runSerialized(pagePath(deps, sessionId, ref), async () => {
    if (deps.store.getState().generating) return handled(designFailure("page_busy"));
    const inputs = await readInputs(deps, sessionId, ref);
    if (isFailure(inputs)) return handled(inputs);
    const { page, ours, theirs, copy, source, merge } = inputs;
    const current = expected === undefined ? null : modifiedSince(page.abs, expected);
    if (current !== null) return handled(designFailure("stale", { modifiedAtMs: current }));
    const merged =
      choice === "ours" ? ours : merge.apply(resolutions, choice === "both" ? "ours" : "theirs");
    let modifiedAtMs = statSync(page.abs).mtimeMs;
    if (merged !== ours) {
      const written = await writeDesignPage(
        deps,
        sessionId,
        page,
        merged,
        { label: "Take over a newer version in the Design tab", change: "edit" },
        ours
      );
      if (written.conflict) {
        return handled(designFailure("stale", { modifiedAtMs: written.modifiedAtMs }));
      }
      if (!written.success) return handled(designFailure("save_failed"));
      modifiedAtMs = written.modifiedAtMs ?? modifiedAtMs;
    }
    const variant =
      choice === "both" && theirs !== ours
        ? await writeVariant(deps, sessionId, page, theirs)
        : null;
    try {
      refreshCopyBase(copy.copyRoot, copy.lineage, source, { rel: copy.rel, theirs });
    } catch (error) {
      noteSuppressedError("design-take-over.refresh", error, "best-effort");
    }
    deps.notifyWorkspaceFilesChanged?.([page.abs, ...(variant ? [variant.abs] : [])]);
    return handled({
      success: true,
      written: merged !== ours,
      modifiedAtMs,
      ...(variant ? { variantRef: variant.ref } : {})
    });
  });
}

/** The page's path as the serialization key (a take-over, an edit and an undo of one page never interleave). */
function pagePath(
  deps: Pick<IpcServerDeps, "resolveChatProjectRoots">,
  sessionId: string,
  ref: string
): string {
  try {
    return resolveDesignPage(deps, sessionId, ref).abs;
  } catch {
    return ref;
  }
}

async function writeVariant(
  deps: Pick<IpcServerDeps, "checkpointManager" | "store">,
  sessionId: string,
  page: DesignPage,
  html: string
): Promise<{ abs: string; ref: string } | null> {
  const target = variantTarget(page);
  const written = await writeDesignPage(
    deps,
    sessionId,
    { ...page, abs: target.abs, ref: target.ref },
    html,
    { label: "Keep the newer version as a variant", change: "edit" }
  );
  return written.success ? target : null;
}
