import { existsSync, readFileSync } from "node:fs";
import { copyFile, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDesignOutputType, type DesignOutputType } from "../../../design/design-project.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { openHarnessOwnedDir } from "../../workspace-write/harness-fs.js";
import { writeFileAtomicAsync } from "../../../utils/atomic-write.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { readWhiteboardDocument } from "../../../whiteboard/whiteboard-document.js";
import { assertBesideArtifact } from "./artifact-resolve.js";
import { trimEnds } from "../../../utils/char-trim.js";

export type ArtifactQualityStatus = "pass" | "warn" | "fail" | "info";

export interface ArtifactQualityCheck {
  id: string;
  label: string;
  status: ArtifactQualityStatus;
  message: string;
}

export interface ArtifactQualityReport {
  /** `whiteboard-spec`: renderer-owned markup, spec lint only (hints, never blockers). */
  kind: "html-static" | "whiteboard-spec";
  generatedAt: string;
  score: number;
  summary: string;
  checks: ArtifactQualityCheck[];
  screenshot?: {
    status: "pending";
    message: string;
  };
}

export interface ArtifactVersion {
  id: string;
  path: string;
  createdAt: string;
  bytes: number;
  reason?: string;
}

export interface ArtifactManifest {
  schemaVersion: 1;
  path: string;
  entrypoint: string;
  title: string;
  type: string;
  template: string;
  createdAt: string;
  updatedAt: string;
  localStorageKey?: string;
  assetsDir?: string;
  sourcePrompt?: string;
  changeSummary?: string;
  /**
   * The medium the page declared (a deck, a website, …): recorded once and
   * kept by later saves, whether or not they still carry the page's marker.
   * Never `auto`, which is a project choice.
   */
  medium?: DesignOutputType;
  /**
   * The page is kept off its design's board (a scratch page, a leftover
   * starter, an old variant) without being deleted. Present only when true;
   * later saves carry it, `setArtifactBoardHidden` flips it.
   */
  hiddenFromBoard?: true;
  /**
   * Optional pointer to a structured sidecar spec (whiteboard canvas editor).
   * The spec JSON lives in the artifact's `.mokun` directory and is versioned
   * together with the HTML.
   */
  spec?: {
    kind: "whiteboard";
    schemaVersion: 1;
    /** Workspace-relative path of the spec JSON. */
    path: string;
  };
  versions: ArtifactVersion[];
  quality?: ArtifactQualityReport;
}

function artifactManifestPath(abs: string): string {
  return path.join(path.dirname(abs), ".mokun", `${path.basename(abs)}.artifact.json`);
}

function artifactVersionsDir(abs: string): string {
  return path.join(path.dirname(abs), ".mokun", "versions", path.basename(abs));
}

function artifactMetadataRel(workspaceRoot: string, abs: string): string {
  return path.relative(workspaceRoot, artifactManifestPath(abs));
}

/** Absolute path of the spec JSON beside a whiteboard's HTML. */
export function whiteboardSpecAbsPath(abs: string): string {
  return path.join(path.dirname(abs), ".mokun", "specs", `${path.basename(abs)}.whiteboard.json`);
}

/**
 * A page's manifest as found: there is none, it is readable, or it is there
 * and cannot be answered for. The last says nothing about what the page is, so
 * nothing may be written on the strength of it.
 */
export type ArtifactManifestState =
  | { kind: "absent" }
  | { kind: "ok"; manifest: ArtifactManifest }
  | { kind: "unreadable"; damaged: boolean; error: Error };

/**
 * The manifest exists and cannot be used. `damaged`: it was read and holds no
 * record (it is written atomically, so it is never seen half-written).
 * Otherwise the read itself failed and may succeed the next time.
 */
function unreadableManifest(abs: string, damaged: boolean, cause: unknown): ArtifactManifestState {
  const file = `.mokun/${path.basename(artifactManifestPath(abs))}`;
  const error = new Error(
    `The artifact's record (${file}) could not be read, so nothing was written; ` +
      (damaged
        ? "it is damaged, and the page and its board data do not say what this artifact is. " +
          "Save under a new path, or delete that record and save again."
        : "try again."),
    { cause }
  );
  return { kind: "unreadable", damaged, error };
}

function parseManifest(abs: string, text: string): ArtifactManifestState {
  let cause: unknown;
  try {
    const parsed: unknown = JSON.parse(text);
    if (isRecord(parsed)) return { kind: "ok", manifest: parsed as unknown as ArtifactManifest };
  } catch (error) {
    noteSuppressedError("artifact-manifest.parseManifest", error, "probe");
    cause = error;
  }
  return unreadableManifest(abs, true, cause);
}

function failedManifestRead(abs: string, error: unknown): ArtifactManifestState {
  if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "absent" };
  noteSuppressedError("artifact-manifest.failedManifestRead", error, "probe");
  return unreadableManifest(abs, false, error);
}

export async function inspectArtifactManifest(abs: string): Promise<ArtifactManifestState> {
  let text: string;
  try {
    text = await readFile(artifactManifestPath(abs), "utf8");
  } catch (error) {
    return failedManifestRead(abs, error);
  }
  return parseManifest(abs, text);
}

function inspectArtifactManifestSync(abs: string): ArtifactManifestState {
  let text: string;
  try {
    text = readFileSync(artifactManifestPath(abs), "utf8");
  } catch (error) {
    return failedManifestRead(abs, error);
  }
  return parseManifest(abs, text);
}

/** For showing a page: the manifest, or null when there is none to show. */
export async function readArtifactManifest(abs: string): Promise<ArtifactManifest | null> {
  const state = await inspectArtifactManifest(abs);
  return state.kind === "ok" ? state.manifest : null;
}

/** Whether the page is a whiteboard by its own markup; false also when there is no page. */
async function pageHoldsBoard(abs: string): Promise<boolean> {
  try {
    return readWhiteboardDocument(await readFile(abs, "utf8")) !== null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/**
 * For a write that carries the manifest over: null when there is none to carry,
 * which includes a damaged one the other files make redundant (the page is a
 * board, or nothing says it ever was one); the write then leaves a good record.
 * Any other unreadable manifest throws.
 */
export async function requireArtifactManifest(abs: string): Promise<ArtifactManifest | null> {
  const state = await inspectArtifactManifest(abs);
  if (state.kind !== "unreadable") return state.kind === "ok" ? state.manifest : null;
  if (state.damaged && ((await pageHoldsBoard(abs)) || !existsSync(whiteboardSpecAbsPath(abs))))
    return null;
  throw state.error;
}

/**
 * The spec kind a page's manifest declares. An unreadable manifest beside a
 * saved board still names a whiteboard: it must not be offered as a plain page.
 */
export function artifactSpecKind(abs: string): "dashboard" | "whiteboard" | undefined {
  const state = inspectArtifactManifestSync(abs);
  if (state.kind === "unreadable") {
    return existsSync(whiteboardSpecAbsPath(abs)) ? "whiteboard" : undefined;
  }
  const kind: unknown = state.kind === "ok" ? state.manifest.spec?.kind : undefined;
  return kind === "dashboard" || kind === "whiteboard" ? kind : undefined;
}

/** The manifest record of a page, or null (no manifest, unreadable). */
function readManifestRecord(abs: string): ArtifactManifest | null {
  const state = inspectArtifactManifestSync(abs);
  return state.kind === "ok" ? state.manifest : null;
}

/** The medium a page's manifest records, or null (no manifest, none recorded, unreadable). */
export function readRecordedMedium(abs: string): DesignOutputType | null {
  const medium = readManifestRecord(abs)?.medium;
  return isDesignOutputType(medium) && medium !== "auto" ? medium : null;
}

/** Whether the page's manifest keeps it off its design's board. */
export function readBoardHidden(abs: string): boolean {
  return readManifestRecord(abs)?.hiddenFromBoard === true;
}

export async function writeArtifactManifest(
  abs: string,
  manifest: ArtifactManifest
): Promise<void> {
  const manifestPath = artifactManifestPath(abs);
  assertBesideArtifact(abs, manifestPath);
  await openHarnessOwnedDir(path.dirname(abs), ".mokun");
  await writeFileAtomicAsync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, {
    durable: false
  });
}

function inferArtifactType(rel: string): string {
  const ext = path.extname(rel).toLowerCase();
  if ([".html", ".htm", ".xhtml"].includes(ext)) return "html";
  if ([".ppt", ".pptx", ".key", ".odp"].includes(ext)) return "presentation";
  if ([".xlsx", ".xls", ".csv", ".ods", ".numbers"].includes(ext)) return "spreadsheet";
  if ([".doc", ".docx", ".pdf", ".rtf", ".odt"].includes(ext)) return "document";
  if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"].includes(ext)) return "image";
  if ([".json", ".jsonl", ".xml", ".yaml", ".yml"].includes(ext)) return "data";
  return ext ? ext.slice(1) : "file";
}

export function inferArtifactTypeFromContent(rel: string, content: string): string {
  const type = inferArtifactType(rel);
  if (type === "file" && /^\s*(?:<!doctype\s+html|<html[\s>])/i.test(content)) return "html";
  return type;
}

/**
 * The category label of a page: what the model declared, else the one the page
 * already carried, else its file type. Never read from the page's words.
 */
export function resolveArtifactTemplate(
  rel: string,
  requested: unknown,
  previous?: string | null
): string {
  if (typeof requested === "string" && requested.trim()) return requested.trim().toLowerCase();
  return previous?.trim() || inferArtifactType(rel);
}

export function inferArtifactTitle(rel: string, content: string, requested: unknown): string {
  if (typeof requested === "string" && requested.trim()) return requested.trim();
  const titleMatch = content.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (titleMatch?.[1]?.trim()) return titleMatch[1].trim();
  const h1Match = content.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1Match?.[1]) {
    const text = h1Match[1]
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (text) return text;
  }
  return path.basename(rel);
}

export function artifactStateKey(rel: string): string {
  const slug = trimEnds(
    rel
      .replace(/^artifacts\//, "")
      .replace(/\.[a-z0-9]+$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-"),
    "-"
  ).slice(0, 80);
  return `mokun:${slug || "artifact"}:state`;
}

/** A fresh version id and file beside `abs`, its directory opened as harness-owned. */
async function openVersionSlot(
  abs: string
): Promise<{ id: string; now: string; versionAbs: string }> {
  const now = new Date().toISOString();
  const id = now.replace(/[:.]/g, "-");
  const ext = path.extname(abs);
  const versionAbs = path.join(artifactVersionsDir(abs), `${id}${ext || ".txt"}`);
  assertBesideArtifact(abs, versionAbs);
  await openHarnessOwnedDir(path.dirname(abs), path.join(".mokun", "versions", path.basename(abs)));
  return { id, now, versionAbs };
}

export async function createArtifactVersion(
  workspaceRoot: string,
  abs: string,
  reason?: string,
  /**
   * Companion files copied into the SAME version directory with the SAME
   * version id — the whiteboard spec must never be restored without its HTML
   * (or vice versa).
   */
  companionFiles?: string[]
): Promise<ArtifactVersion | null> {
  let existing;
  try {
    existing = await stat(abs);
  } catch (error) {
    noteSuppressedError("artifact-manifest.createArtifactVersion", error, "probe");
    return null;
  }
  if (!existing.isFile()) return null;
  const { id, now, versionAbs } = await openVersionSlot(abs);
  await copyFile(abs, versionAbs);
  for (const companion of companionFiles ?? []) {
    // First save has no companion yet — nothing to version beside the HTML.
    if (!existsSync(companion)) continue;
    await copyFile(companion, path.join(artifactVersionsDir(abs), `${id}.spec.json`));
  }
  const version: ArtifactVersion = {
    id,
    path: path.relative(workspaceRoot, versionAbs),
    createdAt: now,
    bytes: existing.size
  };
  if (reason) version.reason = reason;
  return version;
}

/**
 * A tool outside the artifact family (a workspace edit) changed an artifact:
 * the replaced content still becomes a version, so the artifact's history
 * does not depend on which tool wrote it. The quality report described the
 * old content and is dropped until the next validation. A file without a
 * manifest is not an artifact and is left alone; returns whether a version
 * was kept.
 */
export async function versionArtifactPreImage(
  workspaceRoot: string,
  abs: string,
  before: string,
  reason: string
): Promise<boolean> {
  const manifest = await readArtifactManifest(abs);
  if (!manifest) return false;
  const { id, now, versionAbs } = await openVersionSlot(abs);
  await writeFile(versionAbs, before, "utf8");
  const version: ArtifactVersion = {
    id,
    path: path.relative(workspaceRoot, versionAbs),
    createdAt: now,
    bytes: Buffer.byteLength(before, "utf8"),
    reason
  };
  const { quality: _stale, ...rest } = manifest;
  await writeArtifactManifest(abs, {
    ...rest,
    updatedAt: now,
    versions: [...(manifest.versions ?? []), version]
  });
  return true;
}

export async function artifactSummary(workspaceRoot: string, abs: string, rel: string) {
  const manifest = await readArtifactManifest(abs);
  const specKind = artifactSpecKind(abs);
  const stats = await stat(abs).catch((error: unknown) => {
    noteSuppressedError("artifact-manifest.artifactSummary", error, "probe");
    return null;
  });
  return {
    path: rel,
    bytes: stats?.isFile() ? stats.size : undefined,
    manifest: manifest
      ? {
          title: manifest.title,
          type: manifest.type,
          template: manifest.template,
          updatedAt: manifest.updatedAt,
          qualityScore: manifest.quality?.score,
          versions: manifest.versions?.length ?? 0,
          metadataPath: artifactMetadataRel(workspaceRoot, abs),
          // Structured-spec pointer surfaced for the canvas editor — Swift
          // decides the editor chrome from this, never from the sidecar file.
          ...(specKind ? { specKind } : {})
        }
      : specKind
        ? { specKind }
        : undefined
  };
}
