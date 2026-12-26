/**
 * Reading a saved whiteboard: its spec sidecar, the board embedded in its HTML,
 * which of the two is current, and the revision a writer checks against. A
 * board whose HTML was edited outside Mokun is adopted here: its sidecar is
 * rewritten from the HTML. Every other write is `artifact-whiteboard-save.ts`.
 */

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { readWhiteboardDocument } from "../../whiteboard/whiteboard-document.js";
import { sameWhiteboard } from "../../whiteboard/whiteboard-merge3.js";
import { normalizeWhiteboardSpec, type WhiteboardSpec } from "../../whiteboard/whiteboard-spec.js";
import { inspectArtifactManifest, whiteboardSpecAbsPath } from "./artifact-manifest.js";
import { assertBesideArtifact } from "./artifact-resolve.js";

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
    noteSuppressedError("artifact-whiteboard-read.latestSpecArtifactPath", error, "probe");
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
      noteSuppressedError("artifact-whiteboard-read.latestSpecArtifactPath-2", error, "probe");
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

export function specFileText(spec: WhiteboardSpec): string {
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
    noteSuppressedError("artifact-whiteboard-read.readSpecSidecar", error, "probe");
  }
  return "damaged";
}

/** The board inside the HTML, or null when there is no file or no board in it. */
export async function embeddedSpec(abs: string): Promise<WhiteboardSpec | null> {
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
    noteSuppressedError("artifact-whiteboard-read.externallyEditedSpec", error, "probe");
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
