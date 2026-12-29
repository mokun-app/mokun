/**
 * The Design tab's and the Canvas's changes to a page file by the user: Edit
 * mode and Tweaks (`editDesignPage`), the version list and restoring a version,
 * and adding a design-system project to the library. Every write goes through
 * the user-write owner (sandbox, then a checkpoint in a run that is never the
 * agent's, then the write) into the page the preview shows — a chat's
 * `artifacts/` page, a project `library/` page or a code session's mockup. Failures are typed (`designFailure`), never thrown.
 */

import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { runAuthor } from "../../checkpoints/checkpoint-file-history.js";
import {
  applyDesignEdit,
  readEditRules,
  renderEditRules,
  type DesignEdit
} from "../../design/design-edits.js";
import { parseDirectEdit, type DirectEdit } from "../../design/design-direct-edit.js";
import { designFailure, refusalFailure, typedFailure } from "../../design/design-error.js";
import { designResultOutcome, timedDesignMoment } from "../../design/design-moments.js";
import { parseSlideEdit } from "../../design/design-slide-edit.js";
import { parseDesignTweaks, resolveTweakEdit } from "../../design/design-tweaks.js";
import { changeKind } from "./design-change-wire.js";
import {
  parseAttributeEdit,
  parseImageReplace,
  stageImage,
  type ImageReplace,
  type StagedImage
} from "./design-image-stage.js";
import { runSerialized } from "../../utils/keyed-serial.js";
import { isRecord } from "../../utils/unknown-record.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";
import {
  designMomentSink,
  isHtmlRef,
  modifiedSince,
  resolveDesignPage,
  resolveReviewPage,
  writeDesignPage,
  writeDesignPageSibling,
  type DesignPage,
  type ReviewPage,
  type UserChange
} from "./design-page-access.js";

const handled = (result: unknown): IpcActionResult => ({ handled: true, result });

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
    case "slides":
      return parseSlideEdit(raw);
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
  deps: Pick<
    IpcServerDeps,
    "attachments" | "checkpointManager" | "notifyWorkspaceFilesChanged" | "store"
  >,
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
  // The rules the saved block now has: a client that drew this change keeps them on the page instead of loading it again.
  const showsRules = isDirectEdit(edit) || !SOURCE_EDITS.has(edit.kind);
  return handled({
    success: true,
    modifiedAtMs: written.modifiedAtMs,
    ...(showsRules ? { css: renderEditRules(readEditRules(applied.html)) } : {})
  });
}

/** Edits of the page source: no stylesheet to preview. */
const SOURCE_EDITS: ReadonlySet<string> = new Set([
  "text",
  "reorder",
  "slides",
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
  if (edit.kind === "slides") {
    const verb = edit.action === "delete" ? "Delete" : "Duplicate";
    return { label: `${verb} slides in the Design tab`, change: "edit" };
  }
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
  deps: Pick<IpcServerDeps, "importDesignSystem" | "resolveChatProjectRoots" | "store">,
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
