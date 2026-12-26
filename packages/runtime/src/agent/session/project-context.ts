// ── Project context ────────────────────────────────────────────────────────
// A chat runtime serves chats of SEVERAL projects at once: "project" lives on
// the conversation (`ProjectScope.workspaceOverride`, resolved by
// `chatProjectRootFor`), not on the process. Everything a chat derives from
// its project — the summary head and tail (design line + sentinel), the read
// grants, the knowledge sources, the memory scope, the structural skills —
// comes from that project's `ProjectContext`: built once per project root,
// cached for the process lifetime and shared by the project's chats, rebuilt
// on manifest edits. Switching projects is a focus change, never a restart.
//
// Code mode keeps one project per process: the only context is the process
// root's, and it carries no chat data.
import path from "node:path";
import {
  designProjectAdmissibleSkillIds,
  designProjectSkillIds
} from "../../design/design-pack.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { AppSettings } from "../../settings/app-settings.js";
import type { MemoryContextInjector } from "../../memory/memory-context-injector.js";
import type { MemoryService } from "../../memory/memory-service.js";
import type { SkillService } from "../../skills/service.js";
import type { DesignProjectFact } from "../../tools/artifact/design-project.js";
import type { MemoryProjectScope } from "../../memory/memory-injection-config.js";

import {
  buildChatWorkspaceSummary,
  isDesignProjectRoot,
  isGenericChatWorkspace,
  renderChatWorkspaceSummary,
  type ChatWorkspaceContext
} from "../../chat/chat-project-context.js";
import {
  findChatProject,
  managedChatProjectRoot,
  projectWorkingFolderPathOf
} from "../../chat/chat-project-index.js";
import { hashWorkspace } from "../../utils/canonical-path.js";
import { resolveMemoryFeatureEnabled } from "../../memory/memory-feature-gate.js";
import { resolveMemoryLinks, type ResolvedMemoryLinks } from "../../chat/memory-links.js";

/** What project resolution reads of a live conversation. */
export interface ProjectScope {
  workspaceOverride: string | null;
  workingFolder: string | null;
  incognito?: boolean;
  readonly skillService: SkillService;
  readonly memoryInjector: MemoryContextInjector | undefined;
}

/** What project resolution reads of the process that holds the conversations. */
export interface ProjectHost {
  isChatMode: boolean;
  configDir: string;
  workspaceRoot: string;
  settings: AppSettings;
  projects: ProjectContexts;
  sessionHost: {
    hasFocus(): boolean;
    readonly focused: ProjectScope;
    liveScopes(): readonly ProjectScope[];
  };
  memoryService: MemoryService | undefined;
  memoryInjector: MemoryContextInjector | undefined;
  refreshWorkspaceSummary: (root?: string) => Promise<void>;
}

/** The chat project a session belongs to: its own attribution, else this process's root. */
export function chatProjectRootFor(
  ctx: Pick<ProjectHost, "workspaceRoot">,
  scope: Pick<ProjectScope, "workspaceOverride">
): string {
  return scope.workspaceOverride ?? ctx.workspaceRoot;
}

export interface ProjectContext {
  /** The project root (resolved). */
  readonly root: string;
  /** The project's memory workspace (`hashWorkspace(root)`). */
  readonly hash: string;
  /** The generic Mokun Chat space: memory only after the user's opt-in. */
  readonly genericChatSpace: boolean;
  /**
   * The project is a Design tab design (its manifest's `design` fact): no
   * memory there. Re-read on every rebuild, so an edit of the fact
   * takes effect with the context.
   */
  designProject: boolean;
  /** Chat mode: the built project part (null until the first build lands, and in code mode). */
  chat: ChatWorkspaceContext | null;
  /** Code mode: the workspaces `settings.memoryLinks` lets it read (a chat project's live in `chat`). */
  codeLinks: ResolvedMemoryLinks;
  /**
   * The folder the project's index record names for all its chats (chat mode).
   * Re-read from the index — never from the manifest — at creation, on every
   * rebuild and by `reloadWorkingFolder`, so a clear takes effect at once.
   */
  workingFolder: string | null;
}

const NO_MEMORY_LINKS: ResolvedMemoryLinks = { hashes: [], labels: {}, linkedProjectNames: [] };

function resolveCodeMemoryLinks(host: ProjectContextHost, root: string): ResolvedMemoryLinks {
  if (host.isChatMode) return NO_MEMORY_LINKS;
  return resolveMemoryLinks({
    configDir: host.configDir,
    self: { root },
    memoryLinks: host.settings.memoryLinks
  });
}

type ProjectContextHost = Pick<ProjectHost, "configDir" | "isChatMode" | "settings">;

/**
 * The per-root cache. `get` never waits (a chat of a project whose context is
 * still building reads the empty one); `ready` waits for the build — every
 * submit awaits it (`submitReadiness`), so no tool runs on a half-built project.
 */
export class ProjectContexts {
  private readonly entries = new Map<string, ProjectContext>();
  private readonly builds = new Map<string, Promise<ProjectContext>>();
  private readonly listeners = new Set<(project: ProjectContext) => void>();

  constructor(
    private readonly host: ProjectContextHost,
    /** The process root: always known, never evicted. */
    readonly processRoot: string
  ) {
    this.get(processRoot);
  }

  get(root: string): ProjectContext {
    const key = path.resolve(root);
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        root: key,
        hash: hashWorkspace(key),
        genericChatSpace: this.host.isChatMode
          ? isGenericChatWorkspace(key, this.host.configDir)
          : false,
        designProject: this.host.isChatMode ? isDesignProjectRoot(key) : false,
        chat: null,
        codeLinks: resolveCodeMemoryLinks(this.host, key),
        workingFolder: this.host.isChatMode
          ? projectWorkingFolderPathOf(this.host.configDir, key)
          : null
      };
      this.entries.set(key, entry);
      if (this.host.isChatMode)
        void this.rebuild(key).catch((error: unknown) => {
          noteSuppressedError("project-context.get", error, "probe");
        });
    }
    return entry;
  }

  /** Re-read the index record's working folder now (the sync half of an edit; the rebuild follows). */
  reloadWorkingFolder(root: string): string | null {
    const entry = this.get(root);
    entry.workingFolder = this.host.isChatMode
      ? projectWorkingFolderPathOf(this.host.configDir, entry.root)
      : null;
    return entry.workingFolder;
  }

  /** The context of `root` once its current build finished. */
  async ready(root: string): Promise<ProjectContext> {
    const entry = this.get(root);
    await this.builds.get(entry.root)?.catch((error: unknown) => {
      noteSuppressedError("project-context.ready", error, "best-effort");
    });
    return entry;
  }

  /** Every project this runtime served so far (process root first). */
  known(): ProjectContext[] {
    return [...this.entries.values()];
  }

  /** Rebuild one project's context (manifest edit) — or every known one. */
  async refresh(root?: string): Promise<void> {
    const roots = root ? [path.resolve(root)] : [...this.entries.keys()];
    await Promise.all(roots.map((r) => this.rebuild(r)));
  }

  /** This runtime already served `root` (its context is cached). */
  has(root: string): boolean {
    return this.entries.has(path.resolve(root));
  }

  /**
   * A deleted project leaves the cache and so the live source set; its rows
   * leave the shared index with the next orphan prune (`retainedKnowledgeRoots`).
   */
  forget(root: string): void {
    const key = path.resolve(root);
    if (key === path.resolve(this.processRoot)) return;
    this.entries.delete(key);
    this.builds.delete(key);
  }

  /** A project's context was (re)built: re-apply it to that project's live chats. */
  onRebuilt(listener: (project: ProjectContext) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private rebuild(root: string): Promise<ProjectContext> {
    const entry = this.get(root);
    if (!this.host.isChatMode) {
      entry.codeLinks = resolveCodeMemoryLinks(this.host, entry.root);
      for (const listener of this.listeners) listener(entry);
      return Promise.resolve(entry);
    }
    const previous = this.builds.get(entry.root) ?? Promise.resolve(entry);
    // Serialized per root: a later edit's build never lands before an earlier one.
    const build = previous
      .catch((error: unknown) => {
        noteSuppressedError("project-context.rebuild", error, "probe");
        return entry;
      })
      .then(() => {
        entry.designProject = isDesignProjectRoot(entry.root);
        this.reloadWorkingFolder(entry.root);
        entry.chat = buildChatWorkspaceSummary(entry.root, this.host.configDir, {
          memoryEnabled: memoryEnabledFor(this.host, entry)
        });
        for (const listener of this.listeners) listener(entry);
        return entry;
      });
    this.builds.set(entry.root, build);
    return build;
  }
}

/** The project a conversation belongs to (code mode: the process's one project). */
export function projectRootOf(
  ctx: Pick<ProjectHost, "isChatMode" | "workspaceRoot">,
  scope: Pick<ProjectScope, "workspaceOverride">
): string {
  return path.resolve(ctx.isChatMode ? chatProjectRootFor(ctx, scope) : ctx.workspaceRoot);
}

/**
 * The chat project whose per-project facts (MCP stack, skills) a conversation
 * uses: its managed chat project, else the process root (the shared Chat
 * Workspace; code mode's one project).
 */
export function managedProjectRootOf(
  ctx: Pick<ProjectHost, "isChatMode" | "configDir" | "workspaceRoot">,
  scope: Pick<ProjectScope, "workspaceOverride">
): string {
  const managed = ctx.isChatMode
    ? managedChatProjectRoot(ctx.configDir, projectRootOf(ctx, scope))
    : undefined;
  return managed ?? ctx.workspaceRoot;
}

/**
 * The project whose MCP stack a conversation uses: its chat project, or the
 * process root (the shared Chat Workspace; code mode's one project).
 */
export function mcpProjectRoot(
  ctx: Pick<ProjectHost, "isChatMode" | "configDir" | "workspaceRoot">,
  scope: Pick<ProjectScope, "workspaceOverride">
): string {
  return managedProjectRootOf(ctx, scope);
}

/** `managedProjectRootOf` for the focused chat (the process root without focus). */
export function focusedManagedRoot(
  ctx: Pick<ProjectHost, "isChatMode" | "configDir" | "workspaceRoot"> & {
    sessionHost: { hasFocus(): boolean; readonly focused: Pick<ProjectScope, "workspaceOverride"> };
  }
): string {
  return managedProjectRootOf(
    ctx,
    ctx.sessionHost.hasFocus() ? ctx.sessionHost.focused : { workspaceOverride: null }
  );
}

export function projectOf(
  ctx: Pick<ProjectHost, "isChatMode" | "workspaceRoot" | "projects">,
  scope: Pick<ProjectScope, "workspaceOverride">
): ProjectContext {
  return ctx.projects.get(projectRootOf(ctx, scope));
}

export type WorkingFolderOrigin = "chat" | "project";

/**
 * The folder a chat reads and writes beyond its own tree, and whose it is: the
 * chat's own choice, else its project's folder. The one answer — grants, tool
 * cwd, knowledge roots, MCP roots, explorers and the summary all read it here.
 * An incognito chat belongs to no project and takes only its own.
 */
export function effectiveWorkingFolder(
  ctx: Pick<ProjectHost, "isChatMode" | "workspaceRoot" | "projects">,
  scope: Pick<ProjectScope, "workspaceOverride" | "workingFolder"> & { incognito?: boolean }
): { path: string; origin: WorkingFolderOrigin } | null {
  if (scope.workingFolder) return { path: scope.workingFolder, origin: "chat" };
  if (!ctx.isChatMode || scope.incognito) return null;
  const inherited = projectOf(ctx, scope).workingFolder;
  return inherited ? { path: inherited, origin: "project" } : null;
}

/** The project the clients show (focus-level: IPC defaults, listings, the wire root). */
export function focusedProject(
  ctx: Pick<ProjectHost, "isChatMode" | "workspaceRoot" | "projects" | "sessionHost">
): ProjectContext {
  return ctx.sessionHost.hasFocus()
    ? projectOf(ctx, ctx.sessionHost.focused)
    : ctx.projects.get(ctx.workspaceRoot);
}

/**
 * The project root an IPC call names: a managed chat project, or this
 * runtime's own root (the shared Chat Workspace). Anything else — and code
 * mode, which has one project — is not a name; the caller keeps the focused
 * chat's project.
 */
export function namedProjectRoot(
  ctx: Pick<ProjectHost, "isChatMode" | "configDir" | "workspaceRoot">,
  requested: string | undefined
): string | undefined {
  if (!ctx.isChatMode || typeof requested !== "string" || requested.length === 0) return undefined;
  const resolved = path.resolve(requested);
  return resolved === path.resolve(ctx.workspaceRoot)
    ? resolved
    : managedChatProjectRoot(ctx.configDir, requested);
}

/**
 * The project a client named, built on demand: a project no chat has opened
 * has no live scope, only its cached context (`ProjectContexts.get`, kept like
 * every served project until the project is deleted — `forget`).
 */
export function namedProject(
  ctx: Pick<ProjectHost, "isChatMode" | "configDir" | "workspaceRoot" | "projects">,
  requested: string | undefined
): ProjectContext | undefined {
  const root = namedProjectRoot(ctx, requested);
  return root ? ctx.projects.get(root) : undefined;
}

/** The project an IPC call acts on: the one it names, else the focused chat's. */
export function addressedProject(
  ctx: Pick<ProjectHost, "isChatMode" | "configDir" | "workspaceRoot" | "projects" | "sessionHost">,
  requested?: string
): ProjectContext {
  return namedProject(ctx, requested) ?? focusedProject(ctx);
}

/**
 * A chat's model-facing summary: its own project's (head rendered on read, tail
 * cached per project). `null` in code mode or while the project's first
 * build is pending — every submit awaits that build first.
 */
export function chatScopeSummary(
  ctx: Pick<ProjectHost, "isChatMode" | "workspaceRoot" | "projects">,
  scope: Pick<ProjectScope, "workspaceOverride">
): string | null {
  if (!ctx.isChatMode) return null;
  const project = projectOf(ctx, scope);
  return project.chat ? renderChatWorkspaceSummary(project.chat, project.root) : null;
}

/** Persistent memory runs for this project (`memory-feature-gate.ts`): projects always, the Mokun Chat space after the opt-in, designs never. */
export function memoryEnabledFor(
  ctx: Pick<ProjectHost, "isChatMode" | "settings">,
  project: Pick<ProjectContext, "genericChatSpace" | "designProject">
): boolean {
  return resolveMemoryFeatureEnabled({
    isChatMode: ctx.isChatMode,
    genericChatSpace: project.genericChatSpace,
    designProject: project.designProject,
    settings: ctx.settings
  });
}

export function projectDesign(project: ProjectContext): DesignProjectFact | null {
  return project.chat?.design ?? null;
}

/** The project's own workspace plus the linked workspaces it may read — nothing else. */
export function projectMemoryHashes(project: ProjectContext): string[] {
  const linked = project.chat?.memoryWorkspaceHashes ?? project.codeLinks.hashes;
  return [...new Set([project.hash, ...linked])];
}

export function projectMemoryScope(
  ctx: Pick<ProjectHost, "isChatMode" | "settings">,
  project: ProjectContext
): MemoryProjectScope {
  return {
    workspaceHash: project.hash,
    workspaceHashes: projectMemoryHashes(project),
    workspaceLabels: project.chat?.memoryWorkspaceLabels ?? project.codeLinks.labels,
    enabled: memoryEnabledFor(ctx, project)
  };
}

/** The memory of the project a client named: its scope hash and, unless memory is off there, the shared service. */
export function namedProjectMemory(
  ctx: Pick<ProjectHost, "isChatMode" | "configDir" | "workspaceRoot" | "projects" | "settings"> &
    Partial<Pick<ProjectHost, "memoryService">>,
  requested: string | undefined
): { memoryService: MemoryService | null; workspaceHash: string } | undefined {
  const project = namedProject(ctx, requested);
  if (!project) return undefined;
  return {
    memoryService: memoryEnabledFor(ctx, project) ? (ctx.memoryService ?? null) : null,
    workspaceHash: project.hash
  };
}

/**
 * Give a chat its project's structural skills and memory scope (chat mode;
 * code mode keeps the process-wide defaults). Runs at scope creation and
 * whenever the project's context is rebuilt — an unchanged set costs nothing.
 */
export function applyProjectToScope(
  ctx: Pick<ProjectHost, "isChatMode" | "workspaceRoot" | "projects" | "settings">,
  scope: Pick<ProjectScope, "workspaceOverride" | "skillService" | "memoryInjector">
): void {
  if (!ctx.isChatMode) return;
  const project = projectOf(ctx, scope);
  const design = projectDesign(project);
  // A design project keeps its output type's pack skill active (Design tab);
  // an `auto` project may load the type skill it picks.
  scope.skillService.setStructuralSkills(
    designProjectSkillIds(design),
    designProjectAdmissibleSkillIds(design)
  );
  scope.memoryInjector?.setProjectScope(projectMemoryScope(ctx, project));
}

/** Re-apply every live chat of `project` (its context was rebuilt) — or of every project. */
export function applyProjectToLiveScopes(ctx: ProjectHost, project?: ProjectContext): void {
  if (!ctx.isChatMode && project) {
    // Code mode: one workspace, one injector shared by every session of the process.
    ctx.memoryInjector?.setWorkspaceHashes(projectMemoryHashes(project));
    ctx.memoryInjector?.setWorkspaceLabels(project.codeLinks.labels);
  }
  for (const scope of ctx.sessionHost.liveScopes()) {
    if (!project || projectRootOf(ctx, scope) === project.root) applyProjectToScope(ctx, scope);
  }
}

/**
 * A client edited project `id` (manifest, documents, read-only paths): a
 * project this runtime serves rebuilds its context now, so its chats see the
 * change on their next submit. Passes the edit's result through.
 */
export function refreshedProject<T>(
  ctx: Pick<ProjectHost, "configDir" | "projects" | "refreshWorkspaceSummary">,
  id: string,
  result: T
): T {
  const root = findChatProject(ctx.configDir, id)?.rootPath;
  if (root && ctx.projects.has(root)) {
    void ctx.refreshWorkspaceSummary(root).catch((error: unknown) => {
      noteSuppressedError("project-context.refreshedProject", error, "best-effort");
    });
  }
  return result;
}

/** `refreshedProject` for several projects (a design folder's members). */
export function refreshedProjects<T>(
  ctx: Pick<ProjectHost, "configDir" | "projects" | "refreshWorkspaceSummary">,
  ids: readonly string[],
  result: T
): T {
  for (const id of ids) refreshedProject(ctx, id, undefined);
  return result;
}
