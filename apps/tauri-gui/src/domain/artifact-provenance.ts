/**
 * Where a copied page came from, in plain words, and where a click on it
 * leads (the `provenance` chip of the `design.preview` and `canvas.page` bars,
 * the "Copied from" row of a page's history). Worded from the runtime's
 * lineage `source` (`artifact-lineage.ts`); a copy never follows its source,
 * so the way back is a plain navigation, and a source that is no longer there
 * leads nowhere.
 */

import { uiText } from "../i18n/ui-text.js";
import type {
  ArtifactLineageFactsView,
  ArtifactLineageSource,
  ArtifactLineageTarget,
  ArtifactLineageView
} from "./artifact-lineage.js";
import { basename } from "./workspace-path.js";
import { trimTrailing } from "./char-trim.js";

/** Where a click goes; a chat's `path` is optional because a unit source names no single page. */
export type ProvenanceRoute =
  | { kind: "chat"; projectId: string; sessionId: string; path?: string }
  | { kind: "design"; projectId: string }
  | { kind: "workspace"; root: string; file?: string; recentId?: string }
  | { kind: "library" };

/** What the client knows about the places a source may lie in. */
export interface ProvenanceWorld {
  chatProjectIds: ReadonlySet<string>;
  designProjectIds: ReadonlySet<string>;
  /** The chat project on screen: a source that names none belongs to it. */
  activeChatProjectId: string | null;
  /** The code workspace this window shows; null: none. */
  codeWorkspace: string | null;
  /**
   * The code folders the app can still open, by `folderKey`, with their recent-workspace id (the native list
   * leaves out a folder that is gone); null: not known (no native shell).
   */
  recentFolders: ReadonlyMap<string, string> | null;
}

/** What the chip says: where the page came from, that the other side is newer or changed, or that the source is gone. */
export type ProvenanceState = "from" | "newer" | "changed" | "gone";

export interface ProvenanceView {
  /** "From your chat “Pitch Q4”" or "Newer version in “Pitch Q4” · View", with what is wrong with the source appended. */
  text: string;
  /** Null: nothing to open (the source is gone, or not this window's workspace). */
  route: ProvenanceRoute | null;
  state: ProvenanceState;
}

export type ProvenanceForm = "from" | "copied";

const norm = (value: string): string => trimTrailing(value.replace(/\\/g, "/"), "/");

/** The key a code folder is found by in `ProvenanceWorld.recentFolders`. */
export const folderKey = norm;

/** The name the wording quotes: the chat page's or design's title, the workspace's folder. */
export function provenanceName(source: ArtifactLineageSource): string | undefined {
  if (source.kind === "workspace") {
    return source.path ? basename(norm(source.path)) : source.title;
  }
  return source.kind === "library" ? undefined : source.title;
}

const KEYS = {
  from: {
    chat: ["designFolders.provenance.from.chat", "designFolders.provenance.from.chatUntitled"],
    design: [
      "designFolders.provenance.from.design",
      "designFolders.provenance.from.designUntitled"
    ],
    workspace: ["designFolders.provenance.from.app", "designFolders.provenance.from.appUntitled"]
  },
  copied: {
    chat: ["designFolders.provenance.copied.chat", "designFolders.provenance.copied.chatUntitled"],
    design: [
      "designFolders.provenance.copied.design",
      "designFolders.provenance.copied.designUntitled"
    ],
    workspace: [
      "designFolders.provenance.copied.app",
      "designFolders.provenance.copied.appUntitled"
    ]
  }
} as const;

/** "From your chat “X”" / "Copied from your chat “X”": the one wording of a source. */
export function provenanceText(source: ArtifactLineageSource, form: ProvenanceForm): string {
  if (source.kind === "library") {
    return uiText(
      form === "from"
        ? "designFolders.provenance.from.library"
        : "designFolders.provenance.copied.library"
    );
  }
  const name = provenanceName(source);
  const [named, bare] = KEYS[form][source.kind];
  return name ? uiText(named, { title: name }) : uiText(bare);
}

/** A page's history starts with its copy: "Copied from …". */
export function copiedFromText(lineage: ArtifactLineageView): string {
  return provenanceText(lineage.source, "copied");
}

const FILE_NAME = /\.[a-z0-9]+$/i;

/**
 * This window's own folder opens with the page pinned. Another folder the app can still open (a native
 * recent) opens by relaunching the window on it, without the pin; a folder that is gone, or unknown, leads
 * nowhere.
 */
function workspaceRoute(
  root: string,
  file: string | undefined,
  world: ProvenanceWorld
): ProvenanceRoute | null {
  if (world.codeWorkspace && norm(root) === norm(world.codeWorkspace)) {
    return { kind: "workspace", root, ...(file ? { file } : {}) };
  }
  const recentId = world.recentFolders?.get(norm(root));
  return recentId ? { kind: "workspace", root, recentId } : null;
}

function routeOf(source: ArtifactLineageSource, world: ProvenanceWorld): ProvenanceRoute | null {
  switch (source.kind) {
    case "chat": {
      const projectId = source.projectId ?? world.activeChatProjectId;
      if (!projectId || !source.sessionId || !world.chatProjectIds.has(projectId)) return null;
      // A unit folder names no page; the chat opens without a pin.
      const page = source.ref && FILE_NAME.test(basename(source.ref)) ? source.ref : undefined;
      return {
        kind: "chat",
        projectId,
        sessionId: source.sessionId,
        ...(page ? { path: page } : {})
      };
    }
    case "design":
      if (!source.projectId || !world.designProjectIds.has(source.projectId)) return null;
      return { kind: "design", projectId: source.projectId };
    case "workspace":
      return source.path ? workspaceRoute(source.path, source.ref, world) : null;
    case "library":
      return { kind: "library" };
  }
}

/** "Newer version in “X” · View": the source of a copy changed after the copy was taken. */
function newerText(source: ArtifactLineageSource): string {
  if (source.kind === "library") return uiText("designFolders.provenance.newerLibrary");
  const name = provenanceName(source);
  return name
    ? uiText("designFolders.provenance.newer", { title: name })
    : uiText("designFolders.provenance.newerUntitled");
}

const CHANGED_KEYS = {
  design: "designFolders.provenance.changed.design",
  library: "designFolders.provenance.changed.library",
  code: "designFolders.provenance.changed.app"
} as const;

function targetRoute(
  target: ArtifactLineageTarget,
  world: ProvenanceWorld
): ProvenanceRoute | null {
  switch (target.kind) {
    case "design":
      return target.projectId && world.designProjectIds.has(target.projectId)
        ? { kind: "design", projectId: target.projectId }
        : null;
    case "library":
      return { kind: "library" };
    case "code":
      return target.path ? workspaceRoute(target.path, undefined, world) : null;
  }
}

/** A source page's quiet chip: its newest changed copy this window can open. */
function changedView(
  facts: ArtifactLineageFactsView,
  world: ProvenanceWorld
): ProvenanceView | null {
  const copies = [...(facts.copiesNewer ?? [])].sort((a, b) => b.modifiedAt - a.modifiedAt);
  for (const copy of copies) {
    const route = targetRoute(copy.target, world);
    if (route) return { text: uiText(CHANGED_KEYS[copy.target.kind]), route, state: "changed" };
  }
  return null;
}

/**
 * The chip of a page: a copy says where it came from (or that its source is
 * newer or gone), a source page says that a copy changed; null for a page with
 * neither. The runtime's `facts` are data; the words and the route are decided
 * here.
 */
export function provenanceView(
  lineage: ArtifactLineageView | undefined,
  facts: ArtifactLineageFactsView | undefined,
  world: ProvenanceWorld
): ProvenanceView | null {
  if (!lineage) return facts ? changedView(facts, world) : null;
  const route = routeOf(lineage.source, world);
  const text = provenanceText(lineage.source, "from");
  if (route && !facts?.sourceGone) {
    return facts?.sourceNewer
      ? { text: newerText(lineage.source), route, state: "newer" }
      : { text, route, state: "from" };
  }
  // Without a native list of folders a workspace of another window may well exist: say it is not open here.
  const elsewhere =
    !facts?.sourceGone &&
    lineage.source.kind === "workspace" &&
    world.codeWorkspace !== null &&
    world.recentFolders === null;
  return {
    text: uiText(elsewhere ? "designFolders.provenance.notOpen" : "designFolders.provenance.gone", {
      text
    }),
    route: null,
    state: "gone"
  };
}
