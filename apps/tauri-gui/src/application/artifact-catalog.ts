/**
 * Chat file catalog: the runtime session listing merged with
 * transcript-derived references (Swift `ArtifactCatalogs.swift`).
 *
 * Authority: runtime `listChatFiles` — a chat session's folder
 * (`<projectRoot>/chats/<sessionId>/`) is its root, so files are addressed
 * by refs (`artifacts/…`, `skill_output/…`, `uploads/…`) and the project
 * library (`<projectRoot>/library/`) by `library/…`. The listing returns both
 * absolute roots; transcript paths inside them map back to refs, everything
 * else stays absolute (working-folder writes, legacy project-level uploads).
 * Pure: `inspector-store.ts` owns the state, `use-inspector-commands.ts` the IO.
 */
import {
  lineageFactsField,
  lineageField,
  sameLineage,
  sameLineageFacts,
  type ArtifactLineageFactsView,
  type ArtifactLineageView
} from "../domain/artifact-lineage.js";
import {
  handedOffField,
  sameHandedOff,
  type HandedOffFrom
} from "../domain/design-handoff-source.js";
import { isRecord } from "../domain/is-record.js";
import { uiText } from "../i18n/ui-text.js";
import { trimTrailing } from "../domain/char-trim.js";

/** `folder`: a deliverable the runtime wrote into the chat's working folder (absolute path). */
export type ArtifactOrigin = "generated" | "uploaded" | "folder";

export interface ArtifactEntry {
  /** Ref (`artifacts/…`, `skill_output/…`, `uploads/…`, `library/…`) or an absolute path. */
  path: string;
  displayName: string;
  size: number;
  modifiedAt: number;
  origin: ArtifactOrigin;
  source: string;
  /** On-disk location from the listing (Open / Reveal / Copy path). */
  absolutePath?: string | undefined;
  /** Session artifact that has a project-library copy. */
  promoted?: boolean | undefined;
  /** A library entry that is a design's hand-off copy: where it came from. */
  handedOffFrom?: HandedOffFrom | undefined;
  /** Where the file was copied from (`lineage` of `listChatFiles`); absent when it is no copy. */
  lineage?: ArtifactLineageView | undefined;
  /** Whether the copy's source changed or vanished, or its copies changed (`lineageFacts` of `listChatFiles`). */
  lineageFacts?: ArtifactLineageFactsView | undefined;
  /** The runtime can open this page in a new design (`listChatFiles`); the client never derives it. */
  canOpenInDesign?: true | undefined;
}

export interface ChatFileRoots {
  sessionRoot: string;
  libraryRoot: string;
}

export interface ChatFileEntry {
  path: string;
  area: "session" | "library";
  absolutePath?: string | undefined;
  size: number;
  modifiedAt: number;
  promoted?: boolean | undefined;
  sourceSessionId?: string | undefined;
  handedOffFrom?: HandedOffFrom | undefined;
  lineage?: ArtifactLineageView | undefined;
  lineageFacts?: ArtifactLineageFactsView | undefined;
  canOpenInDesign?: true | undefined;
}

/**
 * One settled `listChatFiles` answer for a session. `roots: null` records a
 * failed first request: the listing is settled (the unread baseline may form)
 * but contributes nothing.
 */
export interface ChatFilesListing {
  sessionId: string;
  roots: ChatFileRoots | null;
  entries: ChatFileEntry[];
}

const REF_ROOTS: ReadonlySet<string> = new Set(["artifacts", "skill_output", "uploads", "library"]);

function displayNameOf(path: string): string {
  const tail = path.split(/[\\/]/).pop() ?? path;
  return tail.length > 0 ? tail : path;
}

/** POSIX or Windows drive absolute path (no traversal). */
export function isAbsoluteLocalPath(path: string): boolean {
  if (path.includes("\0") || path.split(/[\\/]/).includes("..")) return false;
  return path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
}

/** A runtime file ref the scoped bytes bridge serves (`GET /api/artifacts/<sid>/<ref>`). */
export function isChatFileRef(path: string): boolean {
  if (path.includes("\\") || path.includes("\0")) return false;
  const segments = path.split("/");
  if (segments.length < 2 || !REF_ROOTS.has(segments[0] ?? "")) return false;
  return segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..");
}

/**
 * The route spelling of a file: a chat ref as it is, an absolute path (a
 * working-folder file) as `@fs/<path>`, drive letter first on Windows
 * (`/Users/me/a.md` → `@fs/Users/me/a.md`, `C:\x\a.md` → `@fs/C:/x/a.md`).
 * The runtime's preview gate decides whether the chat may read it.
 */
export function artifactRouteRef(path: string): string {
  if (!isAbsoluteLocalPath(path)) return path;
  const slashed = path.replace(/\\/g, "/");
  return `@fs${slashed.startsWith("/") ? "" : "/"}${slashed}`;
}

function refRoot(path: string): string {
  return path.split("/")[0] ?? "";
}

function normalizeSlashes(path: string): string {
  return trimTrailing(path.replace(/\\/g, "/"), "/");
}

/**
 * `path` relative to `root` (null when outside or the root itself); POSIX
 * paths compare case-sensitively, drive paths case-insensitively.
 */
export function relativeUnder(root: string, path: string): string | null {
  const base = normalizeSlashes(root);
  const target = normalizeSlashes(path);
  if (base.length === 0) return null;
  const fold = /^[A-Za-z]:\//.test(base);
  const prefix = `${base}/`;
  const matches = fold
    ? target.toLowerCase().startsWith(prefix.toLowerCase())
    : target.startsWith(prefix);
  if (!matches) return null;
  const rest = target.slice(prefix.length);
  return rest.length > 0 ? rest : null;
}

/**
 * Map a transcript path to the catalog key: absolute paths inside the
 * session root become session refs, inside the library root `library/…`;
 * refs pass through; anything else stays as-is for the scope gates.
 */
export function chatFileRef(raw: string, roots: ChatFileRoots | null): string {
  const path = raw.trim();
  if (roots === null || !isAbsoluteLocalPath(path)) return path;
  const inSession = relativeUnder(roots.sessionRoot, path);
  if (inSession !== null) return inSession;
  const inLibrary = relativeUnder(roots.libraryRoot, path);
  if (inLibrary !== null) return `library/${inLibrary}`;
  return path;
}

function readListingEntry(value: unknown): ChatFileEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.path !== "string" || !isChatFileRef(value.path)) return null;
  if (typeof value.size !== "number" || typeof value.modifiedAt !== "number") return null;
  const area = refRoot(value.path) === "library" ? "library" : "session";
  if (value.area !== undefined && value.area !== area) return null;
  return {
    path: value.path,
    area,
    size: value.size,
    modifiedAt: value.modifiedAt,
    ...(typeof value.absolutePath === "string" && isAbsoluteLocalPath(value.absolutePath)
      ? { absolutePath: value.absolutePath }
      : {}),
    ...(value.promoted === true ? { promoted: true } : {}),
    ...(value.canOpenInDesign === true ? { canOpenInDesign: true as const } : {}),
    ...(typeof value.sourceSessionId === "string"
      ? { sourceSessionId: value.sourceSessionId }
      : {}),
    ...(area === "library" ? handedOffField(value.handedOffFrom) : {}),
    ...lineageField(value.lineage),
    ...lineageFactsField(value.lineageFacts)
  };
}

/** Parse a `listChatFiles` result; null for a failure or a malformed payload. */
export function readChatFilesListing(sessionId: string, result: unknown): ChatFilesListing | null {
  if (!isRecord(result) || result.success !== true || !Array.isArray(result.entries)) return null;
  const { sessionRoot, libraryRoot } = result;
  if (typeof sessionRoot !== "string" || !isAbsoluteLocalPath(sessionRoot)) return null;
  if (typeof libraryRoot !== "string" || !isAbsoluteLocalPath(libraryRoot)) return null;
  const entries: ChatFileEntry[] = [];
  for (const item of result.entries) {
    const entry = readListingEntry(item);
    if (entry) entries.push(entry);
  }
  return { sessionId, roots: { sessionRoot, libraryRoot }, entries };
}

function sameListing(a: ChatFilesListing, b: ChatFilesListing): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Adopt a `listChatFiles` answer. A response for a session that is no longer
 * live never lands; a failure keeps the session's last good listing (or
 * records a settled empty one); identical content keeps the reference.
 */
export function chatFilesListed(
  prev: ChatFilesListing | null,
  requestedSessionId: string,
  focusedSessionId: string | null,
  result: unknown
): ChatFilesListing | null {
  if (requestedSessionId !== focusedSessionId) return prev;
  const sameSession = prev !== null && prev.sessionId === requestedSessionId;
  const next = readChatFilesListing(requestedSessionId, result);
  if (next === null) {
    return sameSession ? prev : { sessionId: requestedSessionId, roots: null, entries: [] };
  }
  return sameSession && sameListing(prev, next) ? prev : next;
}

/** The listing only feeds the catalog of the session it was fetched for. */
export function chatFilesForSession(
  listing: ChatFilesListing | null,
  sessionId: string | null
): ChatFilesListing | null {
  return listing !== null && sessionId !== null && listing.sessionId === sessionId ? listing : null;
}

export interface TranscriptArtifact {
  path: string;
  source: string;
  uploaded: boolean;
  /** Runtime-attested write outside the chat store (the working folder). */
  folder?: boolean;
  /** Upload byte size when the wire carried one (document `sourceBytes`). */
  size?: number;
}

/** Created deliverables: session refs or the project library. */
function isGeneratedRef(path: string): boolean {
  return isChatFileRef(path) && refRoot(path) !== "uploads";
}

function readTranscriptArtifact(value: unknown): TranscriptArtifact | null {
  if (!isRecord(value)) return null;
  if (typeof value.path !== "string" || value.path.length === 0) return null;
  if (typeof value.source !== "string") return null;
  const uploaded = value.uploaded === true;
  // Uploads: session `uploads/…` refs or absolute (legacy project-level)
  // paths; folder writes: absolute; generated: inside the deliverable scope.
  const folder = !uploaded && value.folder === true && isAbsoluteLocalPath(value.path);
  if (uploaded) {
    if (
      !isAbsoluteLocalPath(value.path) &&
      !(isChatFileRef(value.path) && refRoot(value.path) === "uploads")
    ) {
      return null;
    }
  } else if (!folder && !isGeneratedRef(value.path)) {
    return null;
  }
  return {
    path: value.path,
    source: value.source,
    uploaded,
    ...(folder ? { folder: true } : {}),
    ...(typeof value.size === "number" ? { size: value.size } : {})
  };
}

function compareEntries(a: ArtifactEntry, b: ArtifactEntry): number {
  const lowerA = a.displayName.toLowerCase();
  const lowerB = b.displayName.toLowerCase();
  if (lowerA !== lowerB) return lowerA < lowerB ? -1 : 1;
  if (a.displayName !== b.displayName) return a.displayName < b.displayName ? -1 : 1;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

/**
 * Extract uploaded-file references from transcript messages. Mirrors the
 * upload half of Swift `ArtifactCatalog.collect`: user messages carry
 * `attachmentPaths` (images → "User upload") and `documentAttachments`
 * (`originalPath` + `filename` source + `sourceBytes` size). Session uploads
 * map to `uploads/…` refs; legacy project-level uploads stay absolute.
 */
export function uploadArtifacts(
  messages: unknown,
  roots: ChatFileRoots | null = null
): TranscriptArtifact[] {
  if (!Array.isArray(messages)) return [];
  const found: TranscriptArtifact[] = [];
  const seen = new Set<string>();
  const push = (raw: string, source: string, size?: number): void => {
    const path = chatFileRef(raw, roots);
    if (path.length === 0 || seen.has(path)) return;
    seen.add(path);
    found.push({ path, source, uploaded: true, ...(size ? { size } : {}) });
  };
  for (const item of messages) {
    if (!isRecord(item)) continue;
    if (item.role !== "user") continue;
    if (Array.isArray(item.attachmentPaths)) {
      for (const path of item.attachmentPaths) {
        if (typeof path === "string") push(path, uiText("app.domain.artifacts.userUpload"));
      }
    }
    if (Array.isArray(item.documentAttachments)) {
      for (const doc of item.documentAttachments) {
        if (!isRecord(doc) || typeof doc.originalPath !== "string") continue;
        // Picked references (browser elements) are context, not files.
        if (isRecord(doc.reference)) continue;
        push(
          doc.originalPath,
          typeof doc.filename === "string" && doc.filename.length > 0
            ? doc.filename
            : uiText("app.domain.artifacts.userUpload"),
          typeof doc.sourceBytes === "number" ? doc.sourceBytes : undefined
        );
      }
    }
  }
  return found;
}

/**
 * Extract generated-file references from transcript messages (presentation
 * `targetPath`, `writtenFiles` and dual-channel `path:` action lines).
 * Mirrors the transcript half of Swift `ArtifactCatalog.collect`; absolute
 * paths outside both roots are working-folder writes (`writtenFiles`) or
 * dropped by the merge gate.
 */
export function transcriptArtifacts(
  messages: unknown,
  roots: ChatFileRoots | null = null
): TranscriptArtifact[] {
  if (!Array.isArray(messages)) return [];
  const found: TranscriptArtifact[] = [];
  for (const item of messages) {
    if (!isRecord(item)) continue;
    const toolName =
      typeof item.toolName === "string" && item.toolName.length > 0
        ? item.toolName
        : uiText("app.domain.artifacts.generatedFile");
    const presentation = item.presentation;
    if (!isRecord(presentation)) continue;
    if (typeof presentation.targetPath === "string" && presentation.targetPath.length > 0) {
      found.push({
        path: chatFileRef(presentation.targetPath, roots),
        source: toolName,
        uploaded: false
      });
    }
    // Structured: files the runtime reports as written (incl. the working folder).
    if (Array.isArray(presentation.writtenFiles)) {
      for (const written of presentation.writtenFiles) {
        if (typeof written !== "string" || written.trim().length === 0) continue;
        const path = chatFileRef(written, roots);
        found.push(
          isAbsoluteLocalPath(path)
            ? { path, source: toolName, uploaded: false, folder: true }
            : { path, source: toolName, uploaded: false }
        );
      }
    }
    if (Array.isArray(presentation.actions)) {
      for (const action of presentation.actions) {
        if (typeof action !== "string") continue;
        const trimmed = action.trim();
        if (!trimmed.toLowerCase().startsWith("path:")) continue;
        const candidate = trimmed.slice(5).trim();
        if (candidate.length === 0) continue;
        found.push({ path: chatFileRef(candidate, roots), source: toolName, uploaded: false });
      }
    }
  }
  return found;
}

export function sameCatalog(a: ArtifactEntry[], b: ArtifactEntry[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((entry, index) => {
    const other = b[index];
    return (
      entry.path === other?.path &&
      entry.size === other.size &&
      entry.modifiedAt === other.modifiedAt &&
      entry.origin === other.origin &&
      entry.source === other.source &&
      entry.absolutePath === other.absolutePath &&
      entry.promoted === other.promoted &&
      entry.canOpenInDesign === other.canOpenInDesign &&
      sameHandedOff(entry.handedOffFrom, other.handedOffFrom) &&
      sameLineage(entry.lineage, other.lineage) &&
      sameLineageFacts(entry.lineageFacts, other.lineageFacts)
    );
  });
}

const LISTING_SOURCE = {
  session: uiText("app.domain.artifacts.sessionDeliverables"),
  library: uiText("app.domain.artifacts.projectLibrary")
} as const;

/**
 * Merge the session listing with transcript/upload-derived paths. Listing
 * entries win size/mtime/location; transcript entries contribute the tool
 * source and the paths the listing has not (yet) reported. Sorted by name.
 */
export function mergeArtifactCatalog(
  listing: unknown,
  transcript: unknown,
  uploads: unknown
): ArtifactEntry[] {
  const byPath = new Map<string, ArtifactEntry>();
  const listingSourced = new Set<string>();
  if (Array.isArray(listing)) {
    for (const item of listing) {
      const entry = readListingEntry(item);
      if (!entry || byPath.has(entry.path)) continue;
      listingSourced.add(entry.path);
      byPath.set(entry.path, {
        path: entry.path,
        displayName: displayNameOf(entry.path),
        size: entry.size,
        modifiedAt: entry.modifiedAt,
        origin: refRoot(entry.path) === "uploads" ? "uploaded" : "generated",
        source: LISTING_SOURCE[entry.area],
        ...(entry.absolutePath ? { absolutePath: entry.absolutePath } : {}),
        ...(entry.promoted ? { promoted: true } : {}),
        ...(entry.canOpenInDesign ? { canOpenInDesign: true as const } : {}),
        ...(entry.handedOffFrom ? { handedOffFrom: entry.handedOffFrom } : {}),
        ...(entry.lineage ? { lineage: entry.lineage } : {}),
        ...(entry.lineageFacts ? { lineageFacts: entry.lineageFacts } : {})
      });
    }
  }
  const derived: TranscriptArtifact[] = [];
  for (const item of [
    ...(Array.isArray(transcript) ? transcript : []),
    ...(Array.isArray(uploads) ? uploads : [])
  ]) {
    const parsed = readTranscriptArtifact(item);
    if (parsed) derived.push(parsed);
  }
  for (const item of derived) {
    const existing = byPath.get(item.path);
    if (existing) {
      if (listingSourced.delete(item.path)) {
        byPath.set(item.path, { ...existing, source: item.source });
      }
      continue;
    }
    byPath.set(item.path, {
      path: item.path,
      displayName: displayNameOf(item.path),
      size: item.size ?? 0,
      modifiedAt: 0,
      origin: item.uploaded ? "uploaded" : item.folder ? "folder" : "generated",
      source: item.source
    });
  }
  return [...byPath.values()].sort(compareEntries);
}

// ── Scopes ─────────────────────────────────────────────────────────────
// One catalog, four scopes: what this chat created, its skill output, what
// the user uploaded, and the project library every chat of the project shares.

export type ArtifactCategory = "created" | "uploaded" | "skills" | "library";

export function artifactCategory(entry: Pick<ArtifactEntry, "origin" | "path">): ArtifactCategory {
  if (entry.origin === "uploaded") return "uploaded";
  if (entry.path.startsWith("library/")) return "library";
  return entry.path.startsWith("skill_output/") ? "skills" : "created";
}

/** This chat's own files (everything but the shared project library). */
export function sessionArtifacts(artifacts: ReadonlyArray<ArtifactEntry>): ArtifactEntry[] {
  return artifacts.filter((entry) => artifactCategory(entry) !== "library");
}

/** Created + skill paths of this chat — the ones that light the unread dot. */
export function generatedArtifactPaths(artifacts: ReadonlyArray<ArtifactEntry>): string[] {
  return artifacts
    .filter((entry) => {
      const category = artifactCategory(entry);
      return category === "created" || category === "skills";
    })
    .map((entry) => entry.path);
}

/** Where the OS can open / reveal the file; null for refs the listing has not located. */
export function artifactDiskPath(
  entry: Pick<ArtifactEntry, "path" | "absolutePath">
): string | null {
  if (entry.absolutePath) return entry.absolutePath;
  return isAbsoluteLocalPath(entry.path) ? entry.path : null;
}

/** Session artifacts (`artifacts/…`, `skill_output/…`) can be promoted to the project library. */
export function canPromoteArtifact(entry: Pick<ArtifactEntry, "origin" | "path">): boolean {
  const category = artifactCategory(entry);
  return (category === "created" || category === "skills") && isChatFileRef(entry.path);
}
