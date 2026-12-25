/**
 * The page a chat's model is writing right now, readable before the
 * write lands. A local model needs minutes for a page; its file-write call
 * streams the HTML as tool arguments, and this holder turns the newest state
 * of those arguments into a renderable draft the design view serves
 * (`ipc/artifact-design-view.ts`, `?draft=1`). The draft exists only for
 * the preview: no model text, history or disk file is involved. A narrow
 * edit's streamed old / new strings are applied to the page on disk
 * (`design-draft-edit.ts`); the tool's own write stays the only write.
 *
 * Lifecycle is the live rail's: a draft is carried by the running tool step
 * (`TurnStepSnapshot.designDraft`, or `SubAgentRunStep.designDraft` for a
 * sub-agent's write) and dropped when that step settles.
 */

import fs from "node:fs";
import path from "node:path";

import { resolveEffectiveArtifactToolName } from "../tools/artifact/artifact-actions.js";
import { normalizeArtifactRequestedPath } from "../tools/definitions/handlers/artifact-path-utils.js";
import { peekClosedPathFromPartialArgs } from "./orchestrator/stream-write-path-policy.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { CODE_MOCKUPS_SEGMENTS, isCodeMockupSegments } from "../utils/code-mockups.js";
import { DESIGN_DRAFT_MIN_INTERVAL_MS } from "../design/design-edit-properties.js";
import {
  applyStreamedEdits,
  streamedArguments,
  streamedEditsOf
} from "../design/design-draft-edit.js";
import { isUntouchedStarterCopy } from "../design/design-starter-copy-check.js";
import { hasVisiblePartialContent, repairPartialHtml } from "../design/design-draft-html.js";

/**
 * Past this size the draft stops following the stream and keeps its last state.
 * @provenance cap
 */
export const DESIGN_DRAFT_MAX_CHARS = 1_500_000;

/**
 * What a running write step publishes about its draft from the first streamed
 * content on; clients reload the draft view per `revision` while it is `visible`.
 */
export interface DesignDraftStep {
  /**
   * The workspace-relative file the write targets: `artifacts/<name>/<name>.html`
   * on the chat surface, `.mokun/mockups/<name>/<page>.html` on the code surface.
   */
  ref: string;
  /** Strictly increasing across the holder; changes whenever the served page changes (0 until one is served). */
  revision: number;
  /** When this write's first draft was published (ms since epoch). */
  startedAt: number;
  /** The served draft renders something; false while the page is only a head or an unfinished script. */
  visible: boolean;
  /** Length of the source streamed so far (the file before an append included). */
  chars: number;
}

export type DraftMode = "replace" | "append" | "edit";

/**
 * The key of a sub-agent's write call in the holder: its agent id in front of
 * its own call id, so the calls of parallel children (and the parent's) never meet.
 */
export function childDraftCallId(agentId: string, toolCallId: string): string {
  return `${agentId}:${toolCallId}`;
}

/**
 * The file-write calls whose arguments carry a whole page, its next chunk, or
 * narrow edits of the page on disk.
 */
const DRAFT_TOOL_MODES: Readonly<Record<string, DraftMode>> = {
  workspace_create: "replace",
  create_artifact: "replace",
  update_artifact: "replace",
  workspace_append: "append",
  workspace_replace: "edit",
  patch_artifact: "edit"
};

/** The surface a draft follows: the chat's deliverable area, or the code surface's mockups. */
export type DesignDraftSurface = "chat" | "code";

/** Artifact tools save into `artifacts/` under a name of their own. */
function isArtifactTool(toolName: string): boolean {
  return (
    toolName === "create_artifact" ||
    toolName === "update_artifact" ||
    toolName === "patch_artifact"
  );
}

/**
 * The workspace-relative ref a write's `path` argument names, or null when the
 * write is no HTML page of the surface's drafting area: `artifacts/` on the
 * chat surface, `.mokun/mockups/` on the code surface. Artifact tools name
 * their entry the way the save does (`index.html` is named after its folder).
 */
export function draftTargetRef(
  chatRoot: string,
  toolName: string,
  rawPath: string,
  surface: DesignDraftSurface = "chat"
): string | null {
  const slashed = rawPath.trim().replace(/\\/g, "/");
  if (!slashed) return null;
  let relative = slashed;
  if (path.isAbsolute(rawPath.trim())) {
    const inside = path.relative(chatRoot, rawPath.trim()).replace(/\\/g, "/");
    if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) return null;
    relative = inside;
  }
  if (surface === "code") {
    if (!Object.hasOwn(DRAFT_TOOL_MODES, toolName) || isArtifactTool(toolName)) return null;
    const codeRef = path.posix.normalize(relative);
    return isCodeMockupSegments(codeRef.split("/")) && /\.html?$/i.test(codeRef) ? codeRef : null;
  }
  const named = isArtifactTool(toolName)
    ? normalizeArtifactRequestedPath(relative, "<!doctype html>", {
        exists: (logical) => fs.existsSync(path.join(chatRoot, logical))
      })
    : relative;
  const ref = path.posix.normalize(named);
  if (ref.split("/").some((segment) => segment === "..")) return null;
  if (!ref.startsWith("artifacts/") || !/\.html?$/i.test(ref)) return null;
  return ref;
}

interface DraftEntry {
  /** The directory the write's paths are relative to; null = the holder's own root. */
  root: string | null;
  ref: string | null;
  mode: DraftMode;
  lastAttemptAt: number;
  /** The file before an append or edit (read once); null = none. */
  base: string | null | undefined;
  frozen: boolean;
  /** The raw streamed source (base + content, or the edited page), served as the source tail. */
  source: string | null;
  /** The repaired page once it renders something. */
  html: string | null;
  published: DesignDraftStep | null;
}

/** The first renderable state a holder served: when, and what kind of write showed it. */
export interface DesignFirstVisibleDraft {
  /** `Date.now()`-clock time of the publish. */
  at: number;
  mode: DraftMode;
  /** The page file stood on disk before the write (a refine, not a new page). */
  pageExisted: boolean;
}

export interface DesignPageDraftOptions {
  /**
   * The session's working directory (every tool's cwd): the chat session folder,
   * or the code session's workspace — a function when it can move (a worktree bound mid-session).
   */
  chatRoot: string | (() => string);
  /** Which area writes are drafted for; chat by default. */
  surface?: DesignDraftSurface;
  now?: () => number;
  /** The current text of an existing page an append continues; defaults to the file on disk. */
  readBase?: (abs: string) => string | null;
  /** Called once, when the first draft of this holder renders something. */
  onFirstVisible?: (draft: DesignFirstVisibleDraft) => void;
}

function readFileBase(abs: string, within?: string): string | null {
  try {
    const stat = fs.lstatSync(abs);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > DESIGN_DRAFT_MAX_CHARS) return null;
    if (within !== undefined) {
      const inside = path.relative(fs.realpathSync(within), fs.realpathSync(abs));
      if (!inside || inside.startsWith("..") || path.isAbsolute(inside)) return null;
    }
    return fs.readFileSync(abs, "utf8");
  } catch (error) {
    noteSuppressedError("design-page-draft.readFileBase", error, "probe");
    return null;
  }
}

/** `target` with its nearest existing ancestor resolved: a page not written yet still has an identity. */
function realWithMissingTail(target: string): string {
  const missing: string[] = [];
  let probe = path.resolve(target);
  for (;;) {
    try {
      return path.join(fs.realpathSync(probe), ...missing.reverse());
    } catch (error) {
      noteSuppressedError("design-page-draft.realWithMissingTail", error, "probe");
      const parent = path.dirname(probe);
      if (parent === probe) return path.resolve(target);
      missing.push(path.basename(probe));
      probe = parent;
    }
  }
}

function rootOf(options: Pick<DesignPageDraftOptions, "chatRoot">): string {
  return typeof options.chatRoot === "function" ? options.chatRoot() : options.chatRoot;
}

export class DesignPageDraft {
  private readonly entries = new Map<string, DraftEntry>();
  private revision = 0;
  private firstVisibleReported = false;
  private readonly now: () => number;

  constructor(private readonly options: DesignPageDraftOptions) {
    this.now = options.now ?? Date.now;
  }

  private rootOfEntry(entry: DraftEntry): string {
    return entry.root ?? rootOf(this.options);
  }

  private readBase(entry: DraftEntry, ref: string): string | null {
    const root = this.rootOfEntry(entry);
    const abs = path.join(root, ref);
    if (this.options.readBase) return this.options.readBase(abs);
    return readFileBase(
      abs,
      this.options.surface === "code" ? path.join(root, ...CODE_MOCKUPS_SEGMENTS) : undefined
    );
  }

  /**
   * The ref of a file of this session's working directory (a page route's
   * `@fs/` path, symlinks resolved); null for a file outside it.
   */
  refOfFile(abs: string): string | null {
    const rel = path
      .relative(realWithMissingTail(rootOf(this.options)), realWithMissingTail(abs))
      .replace(/\\/g, "/");
    return !rel || rel.startsWith("..") || path.isAbsolute(rel) ? null : rel;
  }

  /**
   * Follow one streaming write call. Returns what the call's step should
   * publish: undefined until the target page and its content have started,
   * the same object while the draft is unchanged. `root` is the directory the
   * call's paths resolve against when it is not the session's own (a
   * sub-agent in a git worktree): the ref stays relative to it, which is where
   * the worktree's merge lands the file in the session's tree.
   */
  observe(
    callId: string,
    toolName: string,
    rawArgs: string,
    root?: string
  ): DesignDraftStep | undefined {
    const handler = resolveEffectiveArtifactToolName(toolName, streamedArguments(rawArgs) ?? {});
    const mode = DRAFT_TOOL_MODES[handler];
    if (!mode) return undefined;
    let entry = this.entries.get(callId);
    if (!entry) {
      entry = {
        root: root ?? null,
        ref: null,
        mode,
        lastAttemptAt: Number.NEGATIVE_INFINITY,
        base: undefined,
        frozen: false,
        source: null,
        html: null,
        published: null
      };
      this.entries.set(callId, entry);
    }
    const now = this.now();
    if (entry.frozen || now - entry.lastAttemptAt < DESIGN_DRAFT_MIN_INTERVAL_MS) {
      return entry.published ?? undefined;
    }
    entry.lastAttemptAt = now;
    this.refresh(entry, handler, rawArgs, now);
    return entry.published ?? undefined;
  }

  private refresh(entry: DraftEntry, toolName: string, rawArgs: string, now: number): void {
    if (entry.ref === null) {
      const rawPath = peekClosedPathFromPartialArgs(rawArgs);
      if (!rawPath) return;
      entry.ref = draftTargetRef(
        this.rootOfEntry(entry),
        toolName,
        rawPath,
        this.options.surface ?? "chat"
      );
      if (entry.ref === null) {
        entry.frozen = true;
        return;
      }
    }
    const args = streamedArguments(rawArgs);
    if (args === null) return;
    const source =
      entry.mode === "edit"
        ? this.editedSource(entry, entry.ref, toolName, args)
        : this.writtenSource(entry, entry.ref, args);
    if (source !== undefined) this.publish(entry, entry.ref, source, now);
  }

  /** The page a write call would leave so far; undefined while nothing is shown yet. */
  private writtenSource(
    entry: DraftEntry,
    ref: string,
    args: Record<string, unknown>
  ): string | undefined {
    if (typeof args.content !== "string") return undefined;
    if (args.content.length > DESIGN_DRAFT_MAX_CHARS) {
      entry.frozen = true;
      return undefined;
    }
    if (entry.mode === "append" && entry.base === undefined) {
      entry.base = this.readBase(entry, ref);
    }
    return (entry.base ?? "") + args.content;
  }

  /**
   * The page on disk with the call's streamed edits applied; null once an edit
   * cannot apply (the call fails and writes nothing), undefined while none shows.
   */
  private editedSource(
    entry: DraftEntry,
    ref: string,
    toolName: string,
    args: Record<string, unknown>
  ): string | null | undefined {
    const root = this.rootOfEntry(entry);
    if (entry.base === undefined) entry.base = this.readBase(entry, ref);
    if (entry.base === null) {
      entry.frozen = true;
      return undefined;
    }
    const surface = this.options.surface ?? "chat";
    const result = applyStreamedEdits(
      entry.base,
      streamedEditsOf(args, (raw) => draftTargetRef(root, toolName, raw, surface) === ref)
    );
    if (result.status === "pending") return undefined;
    if (result.status === "unmatched") {
      entry.frozen = true;
      return null;
    }
    if (result.content.length > DESIGN_DRAFT_MAX_CHARS) {
      entry.frozen = true;
      return undefined;
    }
    return result.content;
  }

  /** Make `source` (null: withdraw the draft) the entry's newest state and step. */
  private publish(entry: DraftEntry, ref: string, source: string | null, now: number): void {
    if (source === null) {
      entry.source = null;
      entry.html = null;
      if (entry.published?.visible) entry.published = { ...entry.published, visible: false };
      return;
    }
    entry.source = source;
    const repaired = repairPartialHtml(source);
    let revision = entry.published?.revision ?? 0;
    if (repaired !== entry.html && hasVisiblePartialContent(repaired)) {
      entry.html = repaired;
      revision = ++this.revision;
      this.reportFirstVisible(entry, ref, now);
    }
    const previous = entry.published;
    const visible = entry.html !== null;
    if (
      previous &&
      previous.revision === revision &&
      previous.visible === visible &&
      previous.chars === source.length
    ) {
      return;
    }
    entry.published = {
      ref,
      revision,
      startedAt: previous?.startedAt ?? now,
      visible,
      chars: source.length
    };
  }

  private reportFirstVisible(entry: DraftEntry, ref: string, at: number): void {
    if (this.firstVisibleReported || !this.options.onFirstVisible) return;
    this.firstVisibleReported = true;
    const abs = path.join(this.rootOfEntry(entry), ref);
    this.options.onFirstVisible({
      at,
      mode: entry.mode,
      pageExisted: fs.existsSync(abs) && !isUntouchedStarterCopy(abs)
    });
  }

  /** The repaired draft of a page, newest first among writes to the same ref; null without one. */
  html(ref: string): string | null {
    let best: DraftEntry | null = null;
    for (const entry of this.entries.values()) {
      if (entry.ref !== ref || !entry.published || entry.html === null) continue;
      if (!best || entry.published.revision > (best.published?.revision ?? 0)) best = entry;
    }
    return best?.html ?? null;
  }

  /** The raw source streamed so far of the newest write to a page; null without one. */
  source(ref: string): string | null {
    let best: DraftEntry | null = null;
    for (const entry of this.entries.values()) {
      if (entry.ref !== ref || !entry.published || entry.source === null) continue;
      if (!best || entry.lastAttemptAt > best.lastAttemptAt) best = entry;
    }
    return best?.source ?? null;
  }

  /** The write's arguments are complete: the real file takes over. */
  end(callId: string): void {
    this.entries.delete(callId);
  }

  /** Keep only the drafts the live rail still carries; a write that failed or was cut leaves none. */
  retain(carriedCallIds: ReadonlySet<string>): void {
    for (const [callId, entry] of this.entries) {
      if (entry.published && !carriedCallIds.has(callId)) this.entries.delete(callId);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

const DRAFTS = new WeakMap<object, DesignPageDraft>();

/** Attach the draft holder of the chat that owns `owner` (its store); null detaches it. */
export function bindDesignDraft(owner: object, draft: DesignPageDraft | null): void {
  if (draft) DRAFTS.set(owner, draft);
  else DRAFTS.delete(owner);
}

export function designDraftOf(owner: object): DesignPageDraft | null {
  return DRAFTS.get(owner) ?? null;
}
