// ── Skills per project ──────────────────────────────────────────────────────
// A chat runtime serves chats of several projects, so the skill catalog is one
// view per project root (`SkillService.forProject` / `bindProject`): global
// skills plus the project's own `.mokun/skills`, behind the project's own
// `skillsEnabled` (`projectSettingsFor`). Code mode keeps
// one project per process: every root resolves to the process's own service.
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { DEFAULT_SKILL_SETTINGS } from "../../skills/types.js";
import {
  PROJECT_SKILL_REL_DIRS,
  getMokunGlobalChatSkillsInstallDir,
  getMokunGlobalSkillsInstallDir,
  getGlobalSkillDiscoveryDirs,
  getProjectChatSkillsInstallDir,
  getProjectSkillsInstallDir
} from "../../utils/skill-paths.js";
import { SkillService } from "../../skills/service.js";
import type { AppSettings } from "../../settings/app-settings.js";
import { claudePluginConfigFiles } from "../../skills/claude-plugin-skills.js";
import { createWorkspaceWatcher } from "../../tools/fs-watcher.js";

import { focusedManagedRoot, managedProjectRootOf, namedProjectRoot } from "./project-context.js";
import { projectDisabled } from "../../chat/app-switches.js";
import { projectSettingsFor } from "../../chat/project-settings.js";

/**
 * Quiet time after the last skill-folder change before project skills are rediscovered: an
 * install writes many files.
 * @provenance design
 */
const SKILL_REDISCOVER_DEBOUNCE_MS = 400;

/** What the per-project skill views read of the process that holds the chats. */
export interface SkillProjectHost {
  settings: AppSettings;
  isChatMode: boolean;
  workspaceRoot: string;
  configDir: string;
  sessionHost: {
    hasFocus(): boolean;
    readonly focused: { workspaceOverride: string | null };
  };
  skillService: SkillService;
  persistProjectSettings: (next: AppSettings) => void;
  persistProjectSettingsOrThrow: (next: AppSettings) => void;
}

/** The host of the whole skill system: it also carries the filter and the clients' refresh signal the system installs. */
export interface SkillSystemHost extends SkillProjectHost {
  applySkillFilter: (root?: string) => void;
  bumpSkillsVersion: () => void;
  hookRunner?: { reload(): void } | null;
  sessionHost: SkillProjectHost["sessionHost"] & {
    liveScopes(): readonly { workspaceOverride: string | null }[];
    onActivityChange(listener: () => void): () => void;
    updateAppState(patch: { skillsVersion: number }): void;
  };
}

/**
 * The project an IPC call acts on: the chat project it names (honoured only
 * for a managed project folder or the shared space, never written elsewhere),
 * else the focused chat's. Code mode has the one workspace.
 */
export function skillTargetRoot(ctx: SkillProjectHost, requested?: string): string {
  if (!ctx.isChatMode) return ctx.workspaceRoot;
  return namedProjectRoot(ctx, requested) ?? focusedManagedRoot(ctx);
}

/** The skills of project `root` (default: the focused chat's). */
export function skillsFor(ctx: SkillProjectHost, root?: string): SkillService {
  if (!ctx.isChatMode) return ctx.skillService;
  return ctx.skillService.forProject(root ?? focusedManagedRoot(ctx));
}

/**
 * Apply a project's master switch (`skillsEnabled`) and its own disable list
 * (`projectDisabledSkills`) to its skills: every discovered skill not on the list is
 * available while the switch is on. No root: every project the
 * catalog knows (a process-wide value moved).
 */
export function applySkillFilter(ctx: SkillProjectHost, root?: string): void {
  if (root === undefined) {
    for (const known of ctx.skillService.knownRoots()) applySkillFilter(ctx, known);
    return;
  }
  skillsFor(ctx, root)
    .setEnabled(projectSettingsFor(ctx, root).skillsEnabled !== false)
    .setDisabledSkills(projectDisabled(ctx, root).skills);
}

/** What changes re-discover the skills of project `root`: skill folders, and plugin config files (watched once their folder exists). */
function projectSkillWatchTargets(root: string): string[] {
  const dirs = [
    getProjectSkillsInstallDir(root),
    getProjectChatSkillsInstallDir(root),
    // Same roots discovery walks — a hand-kept copy missed the *-code dirs.
    ...PROJECT_SKILL_REL_DIRS.map((rel) => path.join(root, rel))
  ].filter((dir) => existsSync(dir));
  const files = claudePluginConfigFiles(os.homedir(), root).filter((file) =>
    existsSync(path.dirname(file))
  );
  return [...new Set([...dirs, ...files])];
}

/**
 * Watches the skill folders of every project with a live chat (plus the
 * process root): an edit re-discovers that project alone. A project's watchers
 * end with its last chat.
 */
export class ProjectSkillWatchers {
  private readonly bound = new Map<string, { targets: string[]; stops: Array<() => void> }>();

  constructor(private readonly onChange: (root: string) => void) {}

  /** Watch exactly `roots`; a root no longer named stops, a named one picks up folders created since. */
  sync(roots: Iterable<string>): void {
    const wanted = new Set([...roots].map((root) => path.resolve(root)));
    for (const [root, held] of this.bound) {
      if (wanted.has(root)) continue;
      for (const stop of held.stops) stop();
      this.bound.delete(root);
    }
    for (const root of wanted) this.bind(root);
  }

  /** A target that did not exist when the root was bound is watched once it does. */
  private bind(root: string): void {
    const targets = projectSkillWatchTargets(root);
    const held = this.bound.get(root);
    if (held && held.targets.join("\0") === targets.join("\0")) return;
    for (const stop of held?.stops ?? []) stop();
    const stops = targets.map(
      (dir) =>
        createWorkspaceWatcher(dir, () => {
          this.onChange(root);
          this.bind(root);
        }).stop
    );
    this.bound.set(root, { targets, stops });
  }

  stop(): void {
    this.sync([]);
  }
}

/** Give a chat's skill view its project (chat mode): its own skills and switches from the first prompt on. */
export function bindScopeSkills(
  ctx: SkillProjectHost,
  scope: { workspaceOverride: string | null; skillService: SkillService }
): void {
  if (!ctx.isChatMode) return;
  const root = managedProjectRootOf(ctx, scope);
  const fresh = !ctx.skillService.knownRoots().includes(path.resolve(root));
  scope.skillService.bindProject(root);
  if (fresh) applySkillFilter(ctx, root);
}

/** Re-discover `roots` (every known project when omitted), re-apply their switches, tell the clients. */
export function rediscoverProjectSkills(
  ctx: SkillSystemHost,
  roots: readonly string[] | undefined
): void {
  // Clear first: discovery results are cached for 2 s and would be stale.
  ctx.skillService.clearCache();
  // A plugin that came, went or was allowed brings its hooks along.
  ctx.hookRunner?.reload();
  for (const root of roots ?? ctx.skillService.knownRoots()) {
    skillsFor(ctx, root).discover();
    ctx.applySkillFilter(root);
  }
  ctx.bumpSkillsVersion();
}

/**
 * The skill system of the process: the process root's service (global skills
 * and the root's own), the live client refresh, and watchers — the global folders for every project, each
 * live chat project's own folders for that project alone.
 */
export function startSkills(ctx: SkillSystemHost): void {
  ctx.skillService = new SkillService(
    {
      ...DEFAULT_SKILL_SETTINGS,
      enabled: ctx.settings.skillsEnabled !== false
    },
    ctx.workspaceRoot
  ).discover();
  // Structural (design) skills are per conversation — `applyProjectToScope`.
  ctx.skillService.setSurfaceMode(ctx.isChatMode ? "chat" : "code");

  ctx.applySkillFilter = (root) => applySkillFilter(ctx, root);
  ctx.applySkillFilter();

  /** Notify GUI clients that the installed skill set changed (live refresh). */
  let skillsVersion = 0;
  ctx.bumpSkillsVersion = () => {
    skillsVersion += 1;
    ctx.sessionHost.updateAppState({ skillsVersion });
  };

  // External/agent edits (new SKILL.md files, deletions, content changes)
  // re-discover and live-refresh the GUI list; `null` = every project.
  const pending = new Set<string | null>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const schedule = (root: string | null): void => {
    pending.add(root);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const roots = pending.has(null) ? undefined : [...(pending as Set<string>)];
      pending.clear();
      rediscoverProjectSkills(ctx, roots);
    }, SKILL_REDISCOVER_DEBOUNCE_MS);
  };
  const globalTargets = [
    getMokunGlobalSkillsInstallDir(),
    getMokunGlobalChatSkillsInstallDir(),
    ...getGlobalSkillDiscoveryDirs()
  ].filter((dir) => existsSync(dir));
  for (const dir of globalTargets) createWorkspaceWatcher(dir, () => schedule(null));
  // The process root's watchers also carry the user-level Claude plugin files, so
  // its changes re-discover every project; a chat project's re-discover that project.
  const processRoot = path.resolve(ctx.workspaceRoot);
  const watchers = new ProjectSkillWatchers((root) => schedule(root === processRoot ? null : root));
  const syncWatchers = (): void => {
    const live = ctx.sessionHost.liveScopes().map((scope) => managedProjectRootOf(ctx, scope));
    watchers.sync(ctx.isChatMode ? [processRoot, ...live] : [processRoot]);
  };
  syncWatchers();
  ctx.sessionHost.onActivityChange(syncWatchers);
}
