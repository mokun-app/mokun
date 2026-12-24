import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertBesideArtifact } from "./artifact-resolve.js";
import { checkpointSubjectPath } from "./sandbox-roots.js";
import { prepareHtmlArtifactContent } from "./artifact-html-prepare.js";
import {
  hasActionableArtifactQualityFindings,
  htmlQualityReport
} from "./artifact-html-quality.js";
import {
  artifactStateKey,
  createArtifactVersion,
  resolveArtifactTemplate,
  inferArtifactTitle,
  inferArtifactTypeFromContent,
  inspectArtifactManifest,
  requireArtifactManifest,
  whiteboardSpecAbsPath,
  writeArtifactManifest,
  type ArtifactManifest,
  type ArtifactQualityReport
} from "./artifact-manifest.js";
import {
  declaredPageMedium,
  readDesignProjectFact,
  resolvePageMedium
} from "../../../design/design-project-fact.js";
import {
  buildWhiteboardDocument,
  readWhiteboardDocument
} from "../../../whiteboard/whiteboard-document.js";
import { WHITEBOARD_EDITOR_BUNDLE } from "../../../whiteboard/whiteboard-editor-bundle.generated.js";
import {
  whiteboardFieldCuts,
  type WhiteboardSpecCut
} from "../../../whiteboard/whiteboard-field-cuts.js";
import { whiteboardQualityReport } from "../../../whiteboard/whiteboard-lint.js";
import { sameWhiteboard } from "../../../whiteboard/whiteboard-merge3.js";
import {
  normalizeWhiteboardSpec,
  WHITEBOARD_LIMITS,
  whiteboardSpecRelPath,
  type WhiteboardSpec
} from "../../../whiteboard/whiteboard-spec.js";
import { writeFileAtomicAsync } from "../../../utils/atomic-write.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { openHarnessOwnedDir } from "../../workspace-write/harness-fs.js";

import { truncate } from "../../../utils/text-utils.js";
/**
 * Keep a page off its design's board, or put it back: the page's manifest
 * records it (`hiddenFromBoard`) and `saveArtifactContent` carries it through
 * every later write. The page's markup is not touched, no version is made. A
 * page that has no manifest yet gets the minimal one, built from the same
 * inference a save uses.
 */
export async function setArtifactBoardHidden(
  abs: string,
  rel: string,
  hidden: boolean
): Promise<ArtifactManifest> {
  const previous = await requireArtifactManifest(abs);
  if (previous && (previous.hiddenFromBoard === true) === hidden) return previous;
  const now = new Date().toISOString();
  const content = previous ? "" : await readFile(abs, "utf8");
  const manifest: ArtifactManifest = previous ?? {
    schemaVersion: 1,
    path: rel,
    entrypoint: rel,
    title: inferArtifactTitle(rel, content, undefined),
    type: inferArtifactTypeFromContent(rel, content),
    template: resolveArtifactTemplate(rel, undefined),
    createdAt: now,
    updatedAt: now,
    versions: []
  };
  // A record made now for a saved board must say so, or it reads as a plain page.
  if (!previous && existsSync(whiteboardSpecAbsPath(abs)) && (await embeddedSpec(abs)))
    manifest.spec = { kind: "whiteboard", schemaVersion: 1, path: whiteboardSpecRelPath(rel) };
  if (hidden) manifest.hiddenFromBoard = true;
  else delete manifest.hiddenFromBoard;
  await writeArtifactManifest(abs, manifest);
  return manifest;
}

export interface SaveArtifactOptions {
  mode: "created" | "updated" | "patched";
  title?: unknown;
  template?: unknown;
  sourcePrompt?: unknown;
  changeSummary?: unknown;
  checkpointManager?: { recordBeforeWrite(filePath: string): void } | undefined;
  /** Absolute paths of sidecar files versioned into the SAME version snapshot. */
  companionVersionFiles?: string[];
  /** Optional structured-spec pointer stamped onto the manifest. */
  manifestSpec?: ArtifactManifest["spec"];
  /**
   * Markup written by a deterministic renderer, not the model: its own spec
   * report replaces the model-markup HTML QA (which the model could never
   * satisfy through the spec).
   */
  rendererQuality?: ArtifactQualityReport;
}

/** The manifest a save leaves: identity carried over from the previous one, this save's facts on top. */
function buildSavedManifest(input: {
  rel: string;
  finalContent: string;
  options: SaveArtifactOptions;
  previousManifest: ArtifactManifest | null;
  version: Awaited<ReturnType<typeof createArtifactVersion>>;
  declared: ArtifactManifest["medium"] | null;
  type: ArtifactManifest["type"];
  stateKey: string | undefined;
  quality: ArtifactQualityReport | undefined;
}): ArtifactManifest {
  const { rel, finalContent, options, previousManifest, version, declared, type } = input;
  const now = new Date().toISOString();
  const manifest: ArtifactManifest = {
    schemaVersion: 1,
    path: rel,
    entrypoint: rel,
    title: inferArtifactTitle(rel, finalContent, options.title),
    type,
    template: resolveArtifactTemplate(rel, options.template, previousManifest?.template),
    createdAt: previousManifest?.createdAt ?? now,
    updatedAt: now,
    versions: [...(previousManifest?.versions ?? []), ...(version ? [version] : [])]
  };
  if (input.stateKey) {
    manifest.localStorageKey = previousManifest?.localStorageKey ?? input.stateKey;
  }
  if (type === "html") manifest.assetsDir = path.join(path.dirname(rel), "assets");
  if (typeof options.sourcePrompt === "string" && options.sourcePrompt.trim()) {
    manifest.sourcePrompt = truncate(options.sourcePrompt.trim(), 4_000, "");
  } else if (previousManifest?.sourcePrompt) {
    manifest.sourcePrompt = previousManifest.sourcePrompt;
  }
  if (typeof options.changeSummary === "string" && options.changeSummary.trim()) {
    manifest.changeSummary = truncate(options.changeSummary.trim(), 2_000, "");
  }
  if (declared) manifest.medium = declared;
  if (previousManifest?.hiddenFromBoard) manifest.hiddenFromBoard = true;
  if (options.manifestSpec) manifest.spec = options.manifestSpec;
  if (input.quality) manifest.quality = input.quality;
  return manifest;
}

function savedMessage(facts: {
  designPage: boolean;
  rendererOwned: boolean;
  needsFixes: boolean;
}): string {
  if (facts.designPage) return "Artifact saved. The preview shows it.";
  if (facts.rendererOwned) {
    return facts.needsFixes
      ? "Artifact saved. The quality report lists spec input that did not render as sent — fix the spec and call the same tool again if it matters to the user."
      : "Artifact saved.";
  }
  return facts.needsFixes
    ? "Artifact saved, but static QA still has findings. Fix the returned quality report before presenting this as complete."
    : "Artifact saved and static QA passed.";
}

/**
 * The single write site for the whole artifact family — create/update/patch
 * plus the whiteboard renderer. The checkpoint call
 * lives here rather than in each caller for that reason: `tool-effects.ts`
 * declares these tools `checkpointedBy: "handler"` because the destination is
 * only known after deliverable scoping, and this is where it becomes known.
 */
export async function saveArtifactContent(
  workspaceRoot: string,
  abs: string,
  rel: string,
  content: string,
  options: SaveArtifactOptions
) {
  // A save carries the manifest over; one that cannot be read stops it first.
  const previousManifest = await requireArtifactManifest(abs);
  // Before any mutation: an update/patch that overwrites a good artifact must
  // stay restorable via /rewind (workspace-relative, absolute in the library).
  options.checkpointManager?.recordBeforeWrite(checkpointSubjectPath(abs, workspaceRoot));
  let finalContent = content;
  let autoFixes: string[] = [];
  const isHtml = inferArtifactTypeFromContent(rel, finalContent) === "html";
  // A page with a medium (a deck, a mockup, an email — set by its Design
  // project, its manifest or its marker) is the designer's markup, judged in
  // the preview: the save-time fixes for model-written pages do not apply to it.
  const declared =
    isHtml && !options.rendererQuality
      ? declaredPageMedium(previousManifest?.medium ?? null, content)
      : null;
  const designPage =
    !options.rendererQuality &&
    isHtml &&
    resolvePageMedium(readDesignProjectFact(workspaceRoot), declared) !== null;
  // Renderer-owned markup is final: the save-time fixes (viewport meta, icon
  // names, icon stylesheet) would corrupt an embedded spec/editor.
  if (isHtml && !options.rendererQuality && !designPage) {
    const prepared = prepareHtmlArtifactContent(finalContent);
    finalContent = prepared.content;
    autoFixes = prepared.autoFixes;
  }

  const version = await createArtifactVersion(
    workspaceRoot,
    abs,
    typeof options.changeSummary === "string" ? options.changeSummary : undefined,
    options.companionVersionFiles
  );
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, finalContent, "utf8");
  const type = inferArtifactTypeFromContent(rel, finalContent);
  const stateKey =
    type === "html" ? (previousManifest?.localStorageKey ?? artifactStateKey(rel)) : undefined;
  const quality =
    options.rendererQuality ??
    (type === "html" && stateKey && !designPage
      ? htmlQualityReport(finalContent, rel, stateKey)
      : undefined);
  const manifest = buildSavedManifest({
    rel,
    finalContent,
    options,
    previousManifest,
    version,
    declared,
    type,
    stateKey,
    quality
  });
  await writeArtifactManifest(abs, manifest);
  const needsFixes = hasActionableArtifactQualityFindings(quality);
  return {
    success: true,
    path: rel,
    writtenPaths: [rel],
    bytes: Buffer.byteLength(finalContent, "utf8"),
    mode: options.mode,
    manifest,
    quality,
    needsFixes,
    valid: !needsFixes,
    message: savedMessage({
      designPage,
      rendererOwned: Boolean(options.rendererQuality),
      needsFixes
    }),
    versionCreated: version,
    ...(autoFixes.length > 0
      ? {
          autoFixes,
          autoFixNote:
            "These fixes are ALREADY APPLIED to the saved file. The artifact is complete — do not re-create or rewrite it because of them."
        }
      : {})
  };
}

/**
 * The whiteboard saved last under `artifactsRoot` (logical `artifacts/…` path
 * of its HTML), or null. Ops name no artifact when the model means "the board"
 * — they edit this one instead of starting a second, empty one.
 */
export async function latestSpecArtifactPath(
  artifactsRoot: string,
  kind: "whiteboard"
): Promise<string | null> {
  const sidecar = new RegExp(`(?:^|/)\\.mokun/specs/([^/]+)\\.${kind}\\.json$`);
  let entries: string[];
  try {
    entries = await readdir(artifactsRoot, { recursive: true });
  } catch (error) {
    noteSuppressedError("artifact-save.latestSpecArtifactPath", error, "probe");
    return null; // no artifacts yet
  }
  let latest: { rel: string; mtime: number } | null = null;
  for (const entry of entries) {
    const posix = entry.split(path.sep).join("/");
    const match = sidecar.exec(posix);
    if (!match) continue;
    const dir = posix.slice(0, posix.length - match[0].length);
    const html = `${dir ? `${dir}/` : ""}${match[1]}`;
    const info = await stat(path.join(artifactsRoot, html)).catch((error: unknown) => {
      noteSuppressedError("artifact-save.latestSpecArtifactPath-2", error, "probe");
      return null;
    });
    if (!info) continue;
    const mtime = (await stat(path.join(artifactsRoot, entry))).mtimeMs;
    if (!latest || mtime > latest.mtime) latest = { rel: `artifacts/${html}`, mtime };
  }
  return latest?.rel ?? null;
}

/** Optimistic-concurrency token: the hash of the spec file bytes on disk. */
export function whiteboardRevision(specFileText: string): string {
  return createHash("sha256").update(specFileText, "utf8").digest("hex");
}

/**
 * The saved board (with the user's edits) for an HTML artifact, or null when
 * the file is not a whiteboard. One loader for the tool, read_artifact,
 * validate_artifact, and the canvas IPC.
 *
 * The HTML file is itself an editable board: when someone edited it outside
 * Mokun (browser autosave into the file), its embedded spec is newer than the
 * sidecar — that board is adopted into the sidecar first, so nothing done
 * elsewhere is lost.
 *
 * A sidecar that is missing or holds no board is answered from the board
 * embedded in the HTML; the next save writes the sidecar again. A sidecar that
 * is there and cannot be answered for throws: null would let the caller lay a
 * new board over it.
 *
 * An unreadable manifest does not say the file is no whiteboard: the board is
 * still answered from its own data (whether it may be saved is
 * `requireArtifactManifest`'s answer). A missing manifest beside a sidecar and
 * a board page is a board too.
 */
export async function loadWhiteboardSpec(
  abs: string
): Promise<{ spec: WhiteboardSpec; revision: string } | null> {
  const manifest = await inspectArtifactManifest(abs);
  if (manifest.kind === "ok" && manifest.manifest.spec?.kind !== "whiteboard") return null;
  const specAbs = whiteboardSpecAbsPath(abs);
  const saved = await readSpecSidecar(specAbs);
  if (manifest.kind === "absent" && (saved === "missing" || !(await embeddedSpec(abs))))
    return null;
  if (saved === "missing" || saved === "damaged") {
    const embedded = await embeddedSpec(abs);
    if (embedded) return { spec: embedded, revision: whiteboardRevision(specFileText(embedded)) };
    if (saved === "damaged") throw unreadableBoard(specAbs);
    return null;
  }
  const external = await externallyEditedSpec(abs, specAbs);
  if (!external || sameWhiteboard(external, saved.spec)) {
    return { spec: saved.spec, revision: whiteboardRevision(saved.text) };
  }
  const text = specFileText(external);
  // A record that could not be read just now may be fine: nothing is written under it.
  if (manifest.kind !== "unreadable" || manifest.damaged) {
    assertBesideArtifact(abs, specAbs);
    await writeFileAtomicAsync(specAbs, text, { durable: false });
  }
  return { spec: external, revision: whiteboardRevision(text) };
}

function specFileText(spec: WhiteboardSpec): string {
  return `${JSON.stringify(spec, null, 2)}\n`;
}

function unreadableBoard(specAbs: string, cause?: unknown): Error {
  return new Error(
    `The whiteboard's saved data (.mokun/specs/${path.basename(specAbs)}) could not be read; ` +
      "it was left untouched.",
    { cause }
  );
}

/** The sidecar's board; "damaged" when the file was read and holds none. */
async function readSpecSidecar(
  specAbs: string
): Promise<{ spec: WhiteboardSpec; text: string } | "missing" | "damaged"> {
  let text: string;
  try {
    text = await readFile(specAbs, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
    throw unreadableBoard(specAbs, error);
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed)) return { spec: normalizeWhiteboardSpec(parsed).spec, text };
  } catch (error) {
    noteSuppressedError("artifact-save.readSpecSidecar", error, "probe");
  }
  return "damaged";
}

/** The board inside the HTML, or null when there is no file or no board in it. */
async function embeddedSpec(abs: string): Promise<WhiteboardSpec | null> {
  try {
    return readWhiteboardDocument(await readFile(abs, "utf8"))?.spec ?? null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** The HTML's embedded board when the HTML was written after the sidecar. */
async function externallyEditedSpec(abs: string, specAbs: string): Promise<WhiteboardSpec | null> {
  try {
    const [html, sidecar] = await Promise.all([stat(abs), stat(specAbs)]);
    if (html.mtimeMs <= sidecar.mtimeMs + 1000) return null;
    return await embeddedSpec(abs);
  } catch (error) {
    noteSuppressedError("artifact-save.externallyEditedSpec", error, "probe");
    return null;
  }
}

/** Stable per-board id (the standalone editor's local autosave key). */
export async function boardIdFor(abs: string, rel: string): Promise<string> {
  const fallback = `board-${createHash("sha256").update(rel).digest("hex").slice(0, 16)}`;
  try {
    return readWhiteboardDocument(await readFile(abs, "utf8"))?.boardId ?? fallback;
  } catch {
    // First save: no file yet.
    return fallback;
  }
}

/**
 * The board changed since the caller loaded `baseRevision` (someone else
 * saved in between). `current` is what is on disk now — merge onto it and
 * save again; never overwrite it.
 */
export class WhiteboardRevisionConflict extends Error {
  constructor(readonly current: { spec: WhiteboardSpec; revision: string }) {
    super("whiteboard changed since it was loaded");
    this.name = "WhiteboardRevisionConflict";
  }
}

/** Saves of one board run one at a time, so the revision check and the write are one step. */
const boardWriteQueue = new Map<string, Promise<void>>();

async function oneWriterPerBoard<T>(abs: string, write: () => Promise<T>): Promise<T> {
  const before = boardWriteQueue.get(abs) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const mine = before.then(() => gate);
  boardWriteQueue.set(abs, mine);
  await before;
  try {
    return await write();
  } finally {
    release();
    if (boardWriteQueue.get(abs) === mine) boardWriteQueue.delete(abs);
  }
}

/**
 * The single write site for the whiteboard canvas: spec JSON +
 * HTML + manifest pointer, one checkpoint pair, one version snapshot holding
 * both files. Callers decide the FINAL spec (merge, ops, or the canvas's full
 * document); this function only normalizes, renders, and writes. Swift and the
 * model never write spec files directly.
 *
 * `baseRevision` is optimistic concurrency for every writer (canvas IPC and
 * the tool alike): the revision the caller built its spec on, or `null` for
 * "there was no board". A board saved meanwhile throws
 * `WhiteboardRevisionConflict` instead of being overwritten. Omitted: no check.
 */
export async function saveWhiteboardContent(
  workspaceRoot: string,
  abs: string,
  rel: string,
  specInput: unknown,
  options: {
    mode: "created" | "updated";
    title?: unknown;
    sourcePrompt?: unknown;
    changeSummary?: unknown;
    checkpointManager?: { recordBeforeWrite(filePath: string): void } | undefined;
    baseRevision?: string | null | undefined;
  }
): Promise<{
  saved: Awaited<ReturnType<typeof saveArtifactContent>>;
  spec: WhiteboardSpec;
  revision: string;
  /** Fields of the given spec that the saved board holds only in part. */
  cuts: WhiteboardSpecCut[];
}> {
  return oneWriterPerBoard(abs, async () => {
    if (options.baseRevision !== undefined) {
      const current = await loadWhiteboardSpec(abs);
      if (current && current.revision !== options.baseRevision)
        throw new WhiteboardRevisionConflict(current);
    }
    return writeWhiteboard(workspaceRoot, abs, rel, specInput, options);
  });
}

async function writeWhiteboard(
  workspaceRoot: string,
  abs: string,
  rel: string,
  specInput: unknown,
  options: Parameters<typeof saveWhiteboardContent>[4]
): Promise<Awaited<ReturnType<typeof saveWhiteboardContent>>> {
  const specAbs = whiteboardSpecAbsPath(abs);
  const specRel = whiteboardSpecRelPath(rel);
  await requireArtifactManifest(abs);
  // Checkpoint BOTH paths before either write (the checkpoint plane is
  // append-only per run, so recording the spec here and the HTML inside
  // saveArtifactContent snapshots both pre-images).
  options.checkpointManager?.recordBeforeWrite(checkpointSubjectPath(specAbs, workspaceRoot));

  const cuts = whiteboardFieldCuts(specInput);
  const normalized = normalizeWhiteboardSpec(specInput).spec;
  if (typeof options.title === "string" && options.title.trim() && options.mode === "created") {
    normalized.title = truncate(options.title.trim(), WHITEBOARD_LIMITS.boardTitleChars, "");
  }

  // Version the PREVIOUS spec next to the previous HTML inside the same
  // version directory — restoring a version without its spec is a bug.
  const companionVersionFiles: string[] = [];
  try {
    await readFile(specAbs, "utf8");
    companionVersionFiles.push(specAbs);
  } catch {
    // ENOENT on the first save is the expected path — no previous spec exists.
    companionVersionFiles.length = 0;
  }

  // The file IS an editable board: static render + embedded spec + editor.
  const html = buildWhiteboardDocument(normalized, {
    boardId: await boardIdFor(abs, rel),
    bundle: WHITEBOARD_EDITOR_BUNDLE
  });
  const saved = await saveArtifactContent(workspaceRoot, abs, rel, html, {
    mode: options.mode,
    title: options.title,
    template: "whiteboard",
    sourcePrompt: options.sourcePrompt,
    changeSummary: options.changeSummary,
    checkpointManager: options.checkpointManager,
    companionVersionFiles,
    rendererQuality: whiteboardQualityReport(normalized),
    manifestSpec: {
      kind: "whiteboard",
      schemaVersion: 1,
      path: specRel
    }
  });

  const specText = specFileText(normalized);
  assertBesideArtifact(abs, specAbs);
  await openHarnessOwnedDir(path.dirname(abs), ".mokun/specs");
  await writeFileAtomicAsync(specAbs, specText, { durable: false });

  return {
    saved,
    spec: normalized,
    revision: whiteboardRevision(specText),
    cuts
  };
}
