/**
 * The Design tab's and the Canvas's changes to a page file by the user: Edit
 * mode and Tweaks (`editDesignPage`), the version list and restoring a version,
 * and adding a design-system project to the library. Every write goes through
 * the user-write owner (sandbox, then a checkpoint in a run that is never the
 * agent's, then the write) into the page the preview shows — a chat's
 * `artifacts/` page, a project `library/` page or a code session's mockup. Failures are typed (`designFailure`), never thrown.
 */

import { randomUUID } from "node:crypto";
import { statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { runAuthor } from "../../checkpoints/checkpoint-file-history.js";
import type { UserChangeKind } from "../../checkpoints/checkpoint-types.js";
import {
  CHAT_LIBRARY_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../../chat/chat-session-layout.js";
import { resolveChatFileAcrossRoots } from "../../chat/chat-files.js";
import {
  applyDesignEdit,
  readEditRules,
  renderEditRules,
  type DesignEdit
} from "../../design/design-edits.js";
import { parseDirectEdit, type DirectEdit } from "../../design/design-direct-edit.js";
import { designFailure, refusalFailure, typedFailure } from "../../design/design-error.js";
import {
  designResultOutcome,
  timedDesignMoment,
  type DesignMomentSink
} from "../../design/design-moments.js";
import { parseDesignTweaks, resolveTweakEdit } from "../../design/design-tweaks.js";
import { changeKind } from "./design-change-wire.js";
import {
  parseAttributeEdit,
  parseImageReplace,
  stageImage,
  type ImageReplace,
  type StagedImage
} from "./design-image-stage.js";
import { writeWorkspaceFileForUser } from "../../tools/workspace-user-write.js";
import { resolveCodeMockupPage, type CodeMockupPage } from "../design-code-page.js";
import { runSerialized } from "../../utils/keyed-serial.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export type DesignPage = ReturnType<typeof resolveChatFileAcrossRoots>;

/** A page the Canvas review reaches: a chat's page, or a code session's mockup. */
export type ReviewPage = DesignPage | CodeMockupPage;

const handled = (result: unknown): IpcActionResult => ({ handled: true, result });

/** Filesystem mtimes round-trip through JSON exactly; this absorbs only float formatting. */
const MTIME_EPSILON_MS = 1;

export const isHtmlRef = (ref: unknown): ref is string =>
  typeof ref === "string" && /\.html?$/i.test(ref);

/** Where a design method records the moments it times: this chat's trace. */
export const designMomentSink =
  (deps: Pick<IpcServerDeps, "agentController">): DesignMomentSink =>
  (input) =>
    deps.agentController.recordDesignMoment(input);

/** The page a ref names in the chat of the envelope session (the preview's own resolver). */
export function resolveDesignPage(deps: IpcServerDeps, sessionId: string, ref: string): DesignPage {
  return resolveChatFileAcrossRoots(
    deps.resolveChatProjectRoots?.(sessionId) ?? [],
    sessionId,
    ref
  );
}

/**
 * The page the Canvas review (pins, versions, frames, element picks) reaches
 * in the envelope session: a chat's page by its ref, in a code session (no chat
 * project roots) a mockup of its workspace by its route path
 * (`design-code-page.ts`). Edit, undo, quick edit and the version list share it;
 * only the library import keeps the chat-only `resolveDesignPage`.
 */
export function resolveReviewPage(deps: IpcServerDeps, sessionId: string, ref: string): ReviewPage {
  const chatRoots = deps.resolveChatProjectRoots?.(sessionId) ?? [];
  return chatRoots.length > 0
    ? resolveChatFileAcrossRoots(chatRoots, sessionId, ref)
    : resolveCodeMockupPage(deps, sessionId, ref);
}

/** The page changed on disk after the client's `expectedModifiedAtMs` baseline. */
export function modifiedSince(abs: string, expected: number): number | null {
  try {
    const current = statSync(abs).mtimeMs;
    return current > expected + MTIME_EPSILON_MS ? current : null;
  } catch (error) {
    noteSuppressedError("design-page-edit.modifiedSince", error, "probe");
    return null;
  }
}

export interface UserChange {
  label: string;
  /** Consecutive changes with one key share a checkpoint run. */
  coalesceKey?: string;
  /** What the change is, read back by the page's undo / redo (`design-page-history.ts`). */
  change: UserChangeKind;
}

/** Where a page is written: the root its write is sandboxed to, its path from there, and whether that root is outside the chat's own checkpoint root. */
function writeTarget(
  page: ReviewPage,
  sessionId: string
): { workspaceRoot: string; relativePath: string; outsideSession: boolean } {
  if (page.area === "workspace") {
    return { workspaceRoot: page.projectRoot, relativePath: page.ref, outsideSession: true };
  }
  if (page.area === "library") {
    return {
      workspaceRoot: chatProjectLibraryRoot(page.projectRoot),
      relativePath: page.ref.slice(CHAT_LIBRARY_DIR.length + 1),
      outsideSession: true
    };
  }
  return {
    workspaceRoot: chatSessionRoot(page.projectRoot, sessionId),
    relativePath: page.ref,
    outsideSession: false
  };
}

/**
 * Write a page as the user. A `library/` page is written in the project
 * library, a chat page in the chat's folder, a code mockup in its workspace —
 * never a copy under another.
 */
export async function writeDesignPage(
  deps: IpcServerDeps,
  sessionId: string,
  page: ReviewPage,
  content: string,
  change: UserChange,
  derivedFrom?: string
): Promise<Awaited<ReturnType<typeof writeWorkspaceFileForUser>>> {
  const target = writeTarget(page, sessionId);
  return writeUnder(deps, target, page.abs, content, change, derivedFrom);
}

/**
 * A file beside the page (`images/…`, a path from the page's folder), written
 * in the page's own write root, so the sandbox and the checkpoint apply as to
 * the page; with the page's `change` (one `coalesceKey`) both land in one run.
 */
export async function writeDesignPageSibling(
  deps: IpcServerDeps,
  sessionId: string,
  page: ReviewPage,
  sibling: string,
  bytes: Uint8Array,
  change: UserChange
): Promise<Awaited<ReturnType<typeof writeWorkspaceFileForUser>>> {
  const target = writeTarget(page, sessionId);
  const relativePath = path.posix.join(path.posix.dirname(target.relativePath), sibling);
  const abs = path.join(path.dirname(page.abs), ...sibling.split("/"));
  return writeUnder(deps, { ...target, relativePath }, abs, bytes, change);
}

async function writeUnder(
  deps: IpcServerDeps,
  target: ReturnType<typeof writeTarget>,
  abs: string,
  content: string | Uint8Array,
  change: UserChange,
  derivedFrom?: string
): Promise<Awaited<ReturnType<typeof writeWorkspaceFileForUser>>> {
  const { workspaceRoot, relativePath, outsideSession } = target;
  const manager = deps.checkpointManager;
  return writeWorkspaceFileForUser({
    workspaceRoot,
    relativePath,
    content,
    ...(derivedFrom !== undefined ? { expectedContent: derivedFrom } : {}),
    ...(manager
      ? {
          checkpointManager: {
            recordBeforeWrite: () => {
              if (!manager.recordUserWrite) return void manager.recordBeforeWrite(abs);
              manager.recordUserWrite(
                abs,
                {
                  ...change,
                  ...(typeof content === "string" ? { writes: content } : {}),
                  duringRun: deps.store.getState().generating
                },
                outsideSession ? { writeRoots: [workspaceRoot] } : {}
              );
            }
          }
        }
      : {})
  });
}

function parseEdit(raw: unknown): DesignEdit | ImageReplace | null {
  if (!isRecord(raw)) return null;
  const strings = (value: unknown): Record<string, string> | null =>
    isRecord(value) && Object.values(value).every((entry) => typeof entry === "string")
      ? (value as Record<string, string>)
      : null;
  switch (raw.kind) {
    case "style": {
      const props = strings(raw.props);
      return typeof raw.selector === "string" && props
        ? { kind: "style", selector: raw.selector, props }
        : null;
    }
    case "tokens": {
      const vars = strings(raw.vars);
      return vars ? { kind: "tokens", vars } : null;
    }
    case "tweak":
      return typeof raw.id === "string" &&
        (typeof raw.value === "string" ||
          typeof raw.value === "boolean" ||
          typeof raw.value === "number")
        ? { kind: "tweak", id: raw.id, value: raw.value }
        : null;
    case "text": {
      if (Array.isArray(raw.runs)) {
        const runs = raw.runs.map((run: unknown) =>
          isRecord(run) && typeof run.from === "string" && typeof run.to === "string"
            ? { from: run.from, to: run.to }
            : null
        );
        return typeof raw.selector === "string" &&
          runs.length > 0 &&
          runs.every((run) => run !== null)
          ? { kind: "text", selector: raw.selector, runs }
          : null;
      }
      return typeof raw.from === "string" && typeof raw.to === "string"
        ? {
            kind: "text",
            from: raw.from,
            to: raw.to,
            ...(typeof raw.selector === "string" ? { selector: raw.selector } : {})
          }
        : null;
    }
    case "notes":
      return typeof raw.slide === "number" &&
        Number.isInteger(raw.slide) &&
        raw.slide >= 0 &&
        typeof raw.notes === "string"
        ? { kind: "notes", slide: raw.slide, notes: raw.notes }
        : null;
    case "image":
      return parseImageReplace(raw);
    case "attribute":
      return parseAttributeEdit(raw);
    default:
      return parseDirectEdit(raw);
  }
}

/** The labels of a gesture's run, which the version list shows. */
const DIRECT_EDIT_LABELS = {
  reorder: "Move an element in the Design tab",
  spacing: "Change spacing in the Design tab",
  resize: "Resize an element in the Design tab",
  align: "Align elements in the Design tab"
} as const;

function isDirectEdit(edit: DesignEdit): edit is DirectEdit {
  return edit.kind in DIRECT_EDIT_LABELS;
}

/** The `<html>` attribute a tweak previews (null removes it); nothing for any other edit. */
function previewAttributes(
  html: string,
  edit: DesignEdit
): { attributes?: Record<string, string | null> } {
  if (edit.kind !== "tweak") return {};
  const target = resolveTweakEdit(parseDesignTweaks(html), edit);
  return target.ok && target.tweak.attribute
    ? { attributes: { [target.tweak.attribute]: target.text } }
    : {};
}

/**
 * `editDesignPage` — Edit mode and Tweaks (`design/design-edits.ts`). With
 * `preview` nothing is written: the answer carries the full preview
 * stylesheet (`css`) the client shows on the live page, and for an attribute
 * tweak the `<html>` attribute to show with it (`attributes`). Otherwise the change
 * is written (checkpointed: Undo / rewind) and the answer carries the page's
 * new `modifiedAtMs` — the baseline for the next change. `expectedModifiedAtMs`
 * (the page's `modifiedAt` as the client last saw it) refuses with code `stale`
 * when the page changed since: a positional selector or a text range of the old
 * source must not land in the new one.
 */
export async function editDesignPage(
  deps: IpcServerDeps,
  params: unknown
): Promise<IpcActionResult> {
  const args = isRecord(params) ? params : {};
  const edit = parseEdit(args.edit);
  if (!edit || !isHtmlRef(args.ref)) return handled(designFailure("invalid_params"));
  const sessionId = deps.store.getState().sessionId;
  let page: ReviewPage;
  try {
    page = resolveReviewPage(deps, sessionId, args.ref);
  } catch {
    return handled(designFailure("page_not_found"));
  }
  const expected =
    typeof args.expectedModifiedAtMs === "number" ? args.expectedModifiedAtMs : undefined;
  const preview = args.preview === true;
  const edited = () =>
    runSerialized(page.abs, () =>
      editLockedPage(deps, sessionId, page, edit, { expected, preview })
    );
  // A preview writes nothing; only the save is the moment.
  return preview
    ? edited()
    : timedDesignMoment(designMomentSink(deps), "edit_saved", edited, (answer) => ({
        ...designResultOutcome(answer),
        variant: edit.kind
      }));
}

/** One read-modify-write of a page; runs alone for its path, so the baseline it checked is the one it writes over. */
async function editLockedPage(
  deps: IpcServerDeps,
  sessionId: string,
  page: ReviewPage,
  requested: DesignEdit | ImageReplace,
  options: { expected: number | undefined; preview: boolean }
): Promise<IpcActionResult> {
  if (options.expected !== undefined) {
    const current = modifiedSince(page.abs, options.expected);
    if (current !== null) return handled(designFailure("stale", { modifiedAtMs: current }));
  }
  let html: string;
  try {
    html = await readFile(page.abs, "utf8");
  } catch {
    return handled(designFailure("page_not_found"));
  }
  // The file a replacement shows is staged before the page names it.
  let staged: StagedImage | null = null;
  let edit: DesignEdit;
  if ("attachmentId" in requested) {
    if (options.preview) return handled(designFailure("invalid_params"));
    const file = await stageImage(deps, requested.attachmentId);
    if ("ok" in file) return handled(refusalFailure(file));
    staged = file;
    edit = { kind: "image", selector: requested.selector, src: file.src };
  } else {
    edit = requested;
  }
  const applied = applyDesignEdit(html, edit);
  if (!applied.ok) return handled(refusalFailure(applied));

  if (options.preview) {
    // Source changes have no stylesheet to show.
    if (SOURCE_EDITS.has(edit.kind)) return handled(designFailure("invalid_params"));
    // The native Design preview shows it through the agent (`setPreviewStyles`,
    // `setPreviewAttributes`).
    return handled({
      success: true,
      css: renderEditRules(readEditRules(applied.html)),
      ...previewAttributes(html, edit)
    });
  }
  const change = changeOf(edit, page);
  if (staged) {
    const placed = await writeDesignPageSibling(
      deps,
      sessionId,
      page,
      staged.src,
      staged.bytes,
      change
    );
    if (!placed.success) return handled(designFailure("save_failed"));
  }
  const written = await writeDesignPage(deps, sessionId, page, applied.html, change, html);
  if (written.conflict) {
    return handled(designFailure("stale", { modifiedAtMs: written.modifiedAtMs }));
  }
  deps.notifyWorkspaceFilesChanged?.([page.abs]);
  if (!written.success) return handled(designFailure("save_failed"));
  if (requested.kind === "image" && "attachmentId" in requested) {
    await deps.attachments?.detach(requested.attachmentId);
  }
  // A gesture shows the page's rules as the saved block now has them (the preview it already drew is theirs).
  return handled({
    success: true,
    modifiedAtMs: written.modifiedAtMs,
    ...(isDirectEdit(edit) ? { css: renderEditRules(readEditRules(applied.html)) } : {})
  });
}

/** Edits of the page source: no stylesheet to preview. */
const SOURCE_EDITS: ReadonlySet<string> = new Set([
  "text",
  "reorder",
  "notes",
  "image",
  "attribute"
]);

/**
 * How an edit is recorded. A series of style edits and a series of tweaks each
 * share a run; a gesture and a notes edit are steps of their own, so one undo takes back one.
 */
function changeOf(edit: DesignEdit, page: ReviewPage): UserChange {
  if (isDirectEdit(edit)) return { label: DIRECT_EDIT_LABELS[edit.kind], change: "edit" };
  if (edit.kind === "notes")
    return { label: "Edit speaker notes in the Design tab", change: "edit" };
  // The image file and the page's new `src` are one run, and nothing joins it afterwards.
  if (edit.kind === "image") {
    return {
      label: "Replace an image in the Design tab",
      change: "edit",
      coalesceKey: `image:${page.abs}:${randomUUID()}`
    };
  }
  const tweak = edit.kind === "tokens" || edit.kind === "tweak";
  return {
    label: tweak ? "Tweak in the Design tab" : "Edit in the Design tab",
    change: tweak ? "tweak" : "edit",
    coalesceKey: `edit:${page.abs}`
  };
}

/**
 * A page's earlier versions (the checkpoint plane's pre-images of every run
 * that changed it, newest first) and restoring one: written back through the
 * user-write owner, so the restore is itself a checkpointed change.
 */
export async function designPageVersions(
  deps: IpcServerDeps,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  const args = isRecord(params) ? params : {};
  const manager = deps.checkpointManager;
  if (!isHtmlRef(args.ref)) return handled(designFailure("invalid_params"));
  if (!manager) return handled(designFailure("unavailable"));
  const sessionId = deps.store.getState().sessionId;
  let page: ReviewPage;
  try {
    page = resolveReviewPage(deps, sessionId, args.ref);
  } catch {
    return handled(designFailure("page_not_found"));
  }
  const versions = manager.fileVersions?.(page.abs) ?? [];
  if (method === "listDesignPageVersions") {
    return handled({
      success: true,
      versions: versions.map((version) => ({
        runId: version.runId,
        label: version.label,
        startedAt: version.startedAt,
        existed: version.existed,
        by: runAuthor(version),
        kind: changeKind(version),
        ...(version.snapshotPath ? { snapshotPath: version.snapshotPath } : {})
      }))
    });
  }
  const version = versions.find((entry) => entry.runId === args.runId);
  let content: string;
  try {
    if (!version?.snapshotPath) return handled(designFailure("version_unavailable"));
    content = await readFile(version.snapshotPath, "utf8");
  } catch {
    return handled(designFailure("version_unavailable"));
  }
  const written = await runSerialized(page.abs, () =>
    writeDesignPage(deps, sessionId, page, content, {
      label: "Restore an earlier version",
      change: "restore"
    })
  );
  deps.notifyWorkspaceFilesChanged?.([page.abs]);
  return handled(
    written.success
      ? { success: true, modifiedAtMs: written.modifiedAtMs }
      : designFailure("save_failed")
  );
}

/**
 * The folder a design-system project lives in: the artifact's own folder
 * (`artifacts/<folder>`, `library/<folder>`), whichever page of it was named —
 * the importer finds `DESIGN.md` / `tokens.json` inside. Never the whole
 * `artifacts/`; null for a page that sits directly in it.
 */
function designSystemFolder(page: DesignPage): string | null {
  const depth = page.ref.split("/").length;
  if (depth < 3) return null;
  let folder = path.dirname(page.abs);
  for (let level = depth - 2; level > 1; level -= 1) folder = path.dirname(folder);
  return folder;
}

/**
 * A design-system project (skill `design-design-system`) keeps its `DESIGN.md` and
 * specimen in one artifact folder; that folder goes through the same importer
 * as a picked folder (`design-system-import.ts`).
 */
export async function addDesignSystemToLibrary(
  deps: IpcServerDeps,
  params: unknown
): Promise<IpcActionResult> {
  const ref = isRecord(params) ? params.ref : undefined;
  if (!deps.importDesignSystem) return handled(designFailure("unavailable"));
  if (!isHtmlRef(ref)) return handled(designFailure("invalid_params"));
  const sessionId = deps.store.getState().sessionId;
  let page: DesignPage;
  try {
    page = resolveDesignPage(deps, sessionId, ref);
  } catch {
    return handled(designFailure("page_not_found"));
  }
  const folder = designSystemFolder(page);
  if (!folder) return handled(designFailure("system_folder_required"));
  const imported = await deps.importDesignSystem({ path: folder });
  if (imported.success && imported.system) {
    return handled({ success: true, id: imported.system.id, title: imported.system.title });
  }
  return handled(imported.code ? typedFailure(imported) : designFailure("add_system_failed"));
}
