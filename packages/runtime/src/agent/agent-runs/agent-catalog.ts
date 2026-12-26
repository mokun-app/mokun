// ── Agent catalog (GUI server) ──────────────────────────────────────────────
// Which agents a chat project sees and where their runs live. The definition
// files are the runtime's (`loadAgentCatalog`); this resolves projects and
// scopes: project agents run in their project, app-wide (`user`) agents in the
// shared chat space. Chat mode still offers no `spawn_subagent`.
import {
  canonicalPathKey,
  computeAgentTrustDigest,
  resolveAgentTrust,
  recordAgentTrust,
  type AgentTrustStatus,
  type AgentTrustSubject
} from "./agent-trust.js";
import { effectiveNotifyMode, type NotifyMode } from "../sub-agent/quiet-run.js";
import { grantLabels } from "./grant-label.js";
import { grantSuggestions } from "./grant-suggestions.js";
import { hostTimeZone } from "./host-time-zone.js";
import {
  loadAgentCatalog,
  type AgentCatalog,
  type AgentCatalogEntry
} from "../sub-agent/agent-definitions.js";
import { nextOccurrence, scheduleTriggerKey } from "../sub-agent/schedule.js";
import { scriptCoveredByGrants } from "./script-grant.js";
import { scriptFilesHash, skillContentHash } from "./agent-trust-content.js";
import { withTriggerSummary } from "./trigger-summary.js";
import type {
  AgentDiagnosticWire,
  AgentHomeParam,
  AgentHomeRefusal,
  AgentSummaryWire
} from "./agents-wire.js";
import type { AgentGrantSuggestionWire, AgentPendingWire } from "./agent-run-wire.js";
import type { SkillService } from "../../skills/service.js";

import {
  chatWorkspaceDir,
  findChatProject,
  readChatProjectIndex
} from "../../chat/chat-project-index.js";
import { SHARED_CHAT_PROJECT_ID } from "../../workspace/chat-session-layout.js";
import type { ProjectRecord } from "../../chat/chat-project-types.js";
import { isArchivedProject } from "../../chat/chat-project-archive.js";
import type { AgentRunLedger } from "./agent-run-ledger.js";
import { isRealRun, latestDidNotRun } from "./agent-status-runs.js";

export interface AgentProject {
  projectId: string;
  root: string;
}

interface CatalogHost {
  configDir: string;
  workspaceRoot: string;
  isChatMode: boolean;
}
/** The skills a trust digest pins are looked up where the host has a skill service. */
interface TrustHost {
  configDir: string;
  skillService?: SkillService;
  isChatMode?: boolean;
}

export function sharedAgentProject(ctx: { configDir: string }): AgentProject {
  return { projectId: SHARED_CHAT_PROJECT_ID, root: chatWorkspaceDir(ctx.configDir) };
}

/** The project a route addresses: the named chat project, `null` for none (the shared space), else the one on screen. */
export function resolveAgentProject(
  ctx: CatalogHost & { focusedProjectRoot: () => string },
  projectId?: AgentHomeParam
): AgentProject {
  if (projectId === null) {
    return ctx.isChatMode ? sharedAgentProject(ctx) : { projectId: "", root: ctx.workspaceRoot };
  }
  if (projectId) {
    const record = findChatProject(ctx.configDir, projectId);
    if (!record) throw new Error(`Unknown project: ${projectId}`);
    return { projectId: record.id, root: record.rootPath };
  }
  if (!ctx.isChatMode) return { projectId: "", root: ctx.workspaceRoot };
  const root = ctx.focusedProjectRoot();
  const record = readChatProjectIndex(ctx.configDir).projects.find((p) => p.rootPath === root);
  return { projectId: record?.id ?? SHARED_CHAT_PROJECT_ID, root };
}

/**
 * The skills of project `root` for a lookup that needs the discovered set
 * (an agent definition naming a skill): re-discovered, since a project nobody
 * has a chat in is watched by no one (discovery results are cached for 2 s).
 */
function discoveredSkillsFor(
  ctx: { isChatMode: boolean; skillService: SkillService },
  root: string
): SkillService {
  return ctx.isChatMode ? ctx.skillService.forProject(root).discover() : ctx.skillService;
}

/**
 * The skills an entry names resolve where its runs live (`runProjectOf`): an
 * app-wide agent in the shared space's catalog, the rest in their project's
 * own. A host without a skill service checks nothing.
 */
function homeSkills(
  ctx: TrustHost,
  project: AgentProject,
  entry: Pick<AgentCatalogEntry, "source">
): SkillService | undefined {
  const { skillService } = ctx;
  if (!skillService) return undefined;
  const home = runProjectOf(
    { configDir: ctx.configDir, isChatMode: ctx.isChatMode === true },
    project,
    entry
  );
  return discoveredSkillsFor({ isChatMode: ctx.isChatMode === true, skillService }, home.root);
}

/** `<project>/.mokun/agents` + `<configDir>/agents` + read-only imports. */
export function loadProjectAgents(ctx: TrustHost, project: AgentProject): AgentCatalog {
  const known = new Map<string, Set<string>>();
  const idsFor = (source: AgentCatalogEntry["source"]): Set<string> | undefined => {
    const skills = homeSkills(ctx, project, { source });
    if (!skills) return undefined;
    // The home is the same for every source but `user`: one listing per home.
    const key = source === "user" ? "user" : "project";
    if (!known.has(key))
      known.set(key, new Set(skills.listDiscoveredIdentities().map((s) => s.id)));
    return known.get(key);
  };
  return loadAgentCatalog({
    workspaceRoot: project.root,
    configDir: ctx.configDir,
    ...(ctx.skillService
      ? {
          skillResolves: (id: string, source: AgentCatalogEntry["source"]) =>
            idsFor(source)?.has(id) ?? true
        }
      : {})
  });
}

export function findAgentEntry(catalog: AgentCatalog, name: string): AgentCatalogEntry | undefined {
  const key = name.trim().toLowerCase();
  return catalog.agents.find((entry) => entry.name.toLowerCase() === key);
}

/**
 * Where an agent's runs live: app-wide agents in the shared chat space, the
 * rest in their project. A code runtime has one workspace and no chat space.
 */
export function runProjectOf(
  ctx: Pick<CatalogHost, "configDir" | "isChatMode">,
  project: AgentProject,
  entry: Pick<AgentCatalogEntry, "source">
): AgentProject {
  return entry.source === "user" && ctx.isChatMode ? sharedAgentProject(ctx) : project;
}

/**
 * The home an automation shows: its run project as the chat project it is
 * (`null` = none: the shared space, or a code runtime's one workspace) and
 * whether its handle works in other projects (app-wide, `user`, agents).
 */
export function agentHomeOf(
  ctx: Pick<CatalogHost, "configDir" | "isChatMode">,
  project: AgentProject,
  entry: Pick<AgentCatalogEntry, "source">
): { homeProjectId: string | null; homeProjectName: string | null; callable: boolean } {
  const home = runProjectOf(ctx, project, entry);
  const callable = entry.source === "user";
  if (!ctx.isChatMode || home.projectId === SHARED_CHAT_PROJECT_ID || home.projectId === "") {
    return { homeProjectId: null, homeProjectName: null, callable };
  }
  const record = findChatProject(ctx.configDir, home.projectId);
  return { homeProjectId: home.projectId, homeProjectName: record?.name ?? null, callable };
}

/**
 * Why a chat project cannot be an automation's home, or null: unknown, archived
 * or a design (their triggers are not served). `null` / the shared space are always fine.
 */
export function homeRefusal(
  ctx: Pick<CatalogHost, "configDir" | "isChatMode">,
  projectId: AgentHomeParam | undefined
): AgentHomeRefusal | null {
  if (!ctx.isChatMode || !projectId || projectId === SHARED_CHAT_PROJECT_ID) return null;
  const record = findChatProject(ctx.configDir, projectId);
  if (!record) return "project_not_found";
  if (record.design) return "project_design";
  return isArchivedProject(record) ? "project_archived" : null;
}

/** A chat project whose own agents' triggers are served: not the shared space (served first), a design or an archived project. */
export function servesProjectAgents(
  record: Pick<ProjectRecord, "id" | "design" | "archivedAt">
): boolean {
  return record.id !== SHARED_CHAT_PROJECT_ID && !record.design && !isArchivedProject(record);
}

/**
 * The projects whose agents this runtime serves triggers for. Chat: the shared
 * chat space and the chat projects that are neither designs nor archived. Code:
 * the workspace only.
 */
export function servedProjects(
  ctx: Pick<CatalogHost, "configDir" | "workspaceRoot" | "isChatMode">
): AgentProject[] {
  if (!ctx.isChatMode) return [{ projectId: "", root: ctx.workspaceRoot }];
  const projects: AgentProject[] = [sharedAgentProject(ctx)];
  for (const record of readChatProjectIndex(ctx.configDir).projects) {
    if (!servesProjectAgents(record)) continue;
    projects.push({ projectId: record.id, root: record.rootPath });
  }
  return projects;
}

type ServedAgent = { project: AgentProject; entry: AgentCatalogEntry };

/** In chat mode the first served project is the shared space: it also serves the app-wide agents. */
function servesOwnTriggers(
  ctx: Pick<CatalogHost, "isChatMode">,
  projects: readonly AgentProject[],
  project: AgentProject,
  entry: Pick<AgentCatalogEntry, "source">
): boolean {
  return ctx.isChatMode && project === projects[0]
    ? entry.source === "user" || entry.source === "project"
    : entry.source === "project";
}

/** Imported definitions from the user's own Claude folders are listed once, not once per project. */
function isListedImport(
  projects: readonly AgentProject[],
  project: AgentProject,
  entry: Pick<AgentCatalogEntry, "source">
): boolean {
  if (entry.source === "user" || entry.source === "project") return false;
  return entry.source === "claude-project" || project === projects[0];
}

/**
 * Every agent whose triggers the runtime serves. Chat: the chat projects' own
 * agents and the app-wide ones. Code: the workspace's own agents only — the
 * chat runtime serves the app-wide ones, and one trigger must not fire twice.
 */
export function scheduledAgents(
  ctx: Pick<CatalogHost, "configDir" | "workspaceRoot" | "isChatMode">
): ServedAgent[] {
  const projects = servedProjects(ctx);
  return projects.flatMap((project) =>
    loadProjectAgents(ctx, project)
      .agents.filter((entry) => servesOwnTriggers(ctx, projects, project, entry))
      .map((entry) => ({ project, entry }))
  );
}

/**
 * Imported (Claude folder, plugin) agents the user can run by hand from the
 * projects this runtime serves. They never fire a trigger here, but they take
 * part in the status like any other agent (trust state, Run now).
 */
export function importedAgents(
  ctx: Pick<CatalogHost, "configDir" | "workspaceRoot" | "isChatMode">
): ServedAgent[] {
  const projects = servedProjects(ctx);
  return projects.flatMap((project) =>
    loadProjectAgents(ctx, project)
      .agents.filter((entry) => isListedImport(projects, project, entry))
      .map((entry) => ({ project, entry }))
  );
}

/**
 * Every automation of every served project, each once, for the global page:
 * the projects' own, the app-wide ones and the imports, with the catalogs'
 * diagnostics (a file shadowed in one project's view is reported once).
 */
export function servedAgentCatalog(
  ctx: Pick<CatalogHost, "configDir" | "workspaceRoot" | "isChatMode"> & TrustHost
): { agents: ServedAgent[]; diagnostics: AgentCatalog["diagnostics"] } {
  const projects = servedProjects(ctx);
  const agents: ServedAgent[] = [];
  const diagnostics = new Map<string, AgentCatalog["diagnostics"][number]>();
  for (const project of projects) {
    const catalog = loadProjectAgents(ctx, project);
    for (const entry of catalog.agents) {
      if (
        servesOwnTriggers(ctx, projects, project, entry) ||
        isListedImport(projects, project, entry)
      ) {
        agents.push({ project, entry });
      }
    }
    for (const d of catalog.diagnostics) diagnostics.set(`${d.path}\n${d.message}`, d);
  }
  return { agents, diagnostics: [...diagnostics.values()] };
}

/**
 * The definition as consent sees it: the file's own fields plus the content of
 * what it names but does not contain — each skill's instructions and the script
 * file a `script` command runs. Every trust question (state, digest, recording)
 * goes through here, so the content hashes are computed in one place.
 */
export function agentTrustSubject(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentTrustSubject
): AgentTrustSubject {
  const catalog = entry.skills?.length ? homeSkills(ctx, project, entry) : undefined;
  const skills = catalog
    ? Object.fromEntries(
        (entry.skills ?? []).map((id) => [id, skillContentHash(catalog.getById(id)?.content)])
      )
    : undefined;
  // The script runs where the run lives (`runProjectOf`): app-wide agents in the chat space.
  const runRoot =
    entry.source === "user" && ctx.isChatMode ? sharedAgentProject(ctx).root : project.root;
  const script =
    entry.mode === "script" && entry.script ? scriptFilesHash(entry.script, runRoot) : undefined;
  return skills || script
    ? { ...entry, content: { ...(skills ? { skills } : {}), ...(script ? { script } : {}) } }
    : entry;
}

/**
 * Consent state of a project or imported definition found in `project`; undefined
 * when it holds no powers that need consent. Until `trusted` its triggers do
 * not fire, its grants are not applied and its script does not run.
 */
export function agentTrustOf(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentTrustSubject
): AgentTrustStatus | undefined {
  return resolveAgentTrust(ctx.configDir, project.root, agentTrustSubject(ctx, project, entry));
}

/** The digest `trustAgentDefinition` must echo for `entry`. */
export function agentTrustDigestOf(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentTrustSubject
): string {
  return computeAgentTrustDigest(agentTrustSubject(ctx, project, entry));
}

/** Record the user's consent to `entry` (pinned to `expectedDigest` when given). */
export function recordAgentConsent(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentTrustSubject,
  expectedDigest?: string
): AgentTrustStatus | undefined {
  return recordAgentTrust(
    ctx.configDir,
    project.root,
    agentTrustSubject(ctx, project, entry),
    expectedDigest
  );
}

/** The ledger's key for the user's pause of one agent: canonical run root, source, name. */
export function agentPauseKey(
  root: string,
  entry: Pick<AgentCatalogEntry, "source" | "name">
): string {
  return `${canonicalPathKey(root)}\n${entry.name.toLowerCase()}\n${entry.source}`;
}

/**
 * Whether the user paused this agent. The pause lives user-side (the ledger),
 * never in a repository file a clone could pre-pause or un-pause; a user
 * agent's own `paused` key is only the initial value until the user decides.
 */
export function agentOwnPaused(
  ledger: Pick<AgentRunLedger, "pausedOf"> | undefined,
  root: string,
  entry: Pick<AgentCatalogEntry, "source" | "name" | "paused">
): boolean {
  const decided = ledger?.pausedOf(agentPauseKey(root, entry));
  if (decided !== undefined) return decided;
  return entry.source === "user" && entry.paused === true;
}

/** A schedule or folder trigger that can still fire (a spent `once` cannot). */
export function hasUnattendedTrigger(
  entry: Pick<AgentCatalogEntry, "triggers">,
  now: Date = new Date()
): boolean {
  return (entry.triggers ?? []).some(
    (t) =>
      t.kind === "folder" ||
      (t.kind === "schedule" &&
        (t.every !== "once" || nextOccurrence(t, now, hostTimeZone()) !== null))
  );
}

/**
 * Whether the agent needs the runtime to stay up: a trusted agent with a
 * trigger that can still fire — paused or not, since the user must be able to
 * resume it. The one predicate behind the status' `keepAlive` and the
 * workspace schedule.
 */
export function keepsRuntimeAlive(
  ctx: TrustHost,
  project: AgentProject,
  entry: AgentCatalogEntry,
  now: Date = new Date()
): boolean {
  const trust = agentTrustOf(ctx, project, entry);
  return (!trust || trust.state === "trusted") && hasUnattendedTrigger(entry, now);
}

/** Earliest next scheduled run of an agent (ISO), if any schedule trigger can fire. */
export function nextRunOf(
  entry: Pick<AgentCatalogEntry, "triggers">,
  now: Date = new Date()
): string | undefined {
  let best: Date | null = null;
  for (const trigger of entry.triggers ?? []) {
    if (trigger.kind !== "schedule") continue;
    const next = nextOccurrence(trigger, now, hostTimeZone());
    if (next && (!best || next < best)) best = next;
  }
  return best?.toISOString();
}

/** The mode the agent notifies in: the written one, else the default for its triggers. */
export function entryNotifyMode(entry: Pick<AgentCatalogEntry, "notify" | "triggers">): NotifyMode {
  return effectiveNotifyMode(entry.notify?.mode, hasUnattendedTrigger(entry));
}

export function agentTitle(entry: Pick<AgentCatalogEntry, "title" | "name">): string {
  return entry.title ?? entry.name;
}

/** Indices of `once` triggers whose slot has been handled. */
function doneTriggers(
  ledger: AgentRunLedger,
  root: string,
  entry: AgentCatalogEntry
): { doneTriggers?: number[] } {
  const done: number[] = [];
  (entry.triggers ?? []).forEach((trigger, index) => {
    if (trigger.kind !== "schedule" || trigger.every !== "once") return;
    const last = ledger.lastScheduledAt(root, entry.name, scheduleTriggerKey(trigger));
    const slot = nextOccurrence(trigger, new Date(0), hostTimeZone());
    if (last && slot && Date.parse(last) >= slot.getTime()) done.push(index);
  });
  return done.length > 0 ? { doneTriggers: done } : {};
}

function suggestionsOf(
  ledger: AgentRunLedger,
  root: string,
  entry: AgentCatalogEntry
): { grantSuggestions?: AgentGrantSuggestionWire[] } {
  const found = grantSuggestions(ledger.allowedReadsOf(root, entry.name), entry.grants ?? []);
  return found.length > 0 ? { grantSuggestions: found } : {};
}

function grantUse(
  ledger: AgentRunLedger,
  root: string,
  entry: AgentCatalogEntry
): { grantLastUsedAt?: Record<string, number> } {
  const used = ledger.grantLastUsedAt(root, entry.name, entry.grants ?? []);
  return Object.keys(used).length > 0 ? { grantLastUsedAt: used } : {};
}

export function summarizeAgent(
  ctx: TrustHost & Pick<CatalogHost, "isChatMode">,
  project: AgentProject,
  entry: AgentCatalogEntry,
  ledger: AgentRunLedger,
  now: Date = new Date(),
  diagnostics: AgentDiagnosticWire[] | undefined = undefined,
  locale?: string,
  pending?: readonly AgentPendingWire[]
): AgentSummaryWire {
  const home = runProjectOf(ctx, project, entry);
  const runs = ledger.runsOf(home.root, entry.name);
  const last = runs.find(isRealRun);
  const didNotRun = latestDidNotRun(runs);
  const trust = agentTrustOf(ctx, project, entry);
  const shown: AgentDiagnosticWire[] = [
    ...(trust && trust.state !== "trusted"
      ? [{ code: "needs_trust" as const, subject: entry.name }]
      : []),
    ...(diagnostics ?? [])
  ];
  const nextRunAt = trust && trust.state !== "trusted" ? undefined : nextRunOf(entry, now);
  return {
    name: entry.name,
    title: agentTitle(entry),
    projectId: runProjectOf(ctx, project, entry).projectId,
    description: entry.description,
    prompt: entry.prompt,
    source: entry.source,
    readOnly: entry.readOnly,
    path: entry.path,
    ...(entry.tools ? { tools: entry.tools } : {}),
    ...agentHomeOf(ctx, project, entry),
    ...(entry.model ? { model: entry.model } : {}),
    ...(entry.thinking ? { thinking: entry.thinking } : {}),
    triggers: (entry.triggers ?? []).map((trigger) => withTriggerSummary(trigger, locale)),
    grants: entry.grants ?? [],
    grantLabels: grantLabels(entry.grants ?? []),
    ...grantUse(ledger, runProjectOf(ctx, project, entry).root, entry),
    ...suggestionsOf(ledger, runProjectOf(ctx, project, entry).root, entry),
    ...(entry.notify ? { notify: entry.notify } : {}),
    notifyMode: entryNotifyMode(entry),
    paused: agentOwnPaused(ledger, runProjectOf(ctx, project, entry).root, entry),
    ...(nextRunAt ? { nextRunAt } : {}),
    ...(last
      ? { lastRun: { sessionId: last.sessionId, status: last.status, startedAt: last.startedAt } }
      : {}),
    waiting: runs.some((run) => run.status === "waiting"),
    ...(didNotRun ? { didNotRun } : {}),
    ...(pending && pending.length > 0 ? { pending: [...pending] } : {}),
    ...doneTriggers(ledger, runProjectOf(ctx, project, entry).root, entry),
    session: entry.session ?? "new",
    deliver: entry.deliver ?? [],
    skills: entry.skills ?? [],
    mode: entry.mode ?? "agent",
    ...(entry.script ? { script: entry.script } : {}),
    ...(entry.workflow ? { workflow: entry.workflow } : {}),
    ...(entry.mode === "script" && entry.script
      ? { scriptGranted: scriptCoveredByGrants(entry.script, entry.grants ?? [], home.root) }
      : {}),
    ...(shown.length > 0 ? { diagnostics: shown } : {}),
    ...(trust ? { trust: trust.state } : {}),
    // Always: a link's consent card for a definition without powers still echoes the digest it saw.
    trustDigest: trust?.digest ?? agentTrustDigestOf(ctx, project, entry)
  };
}
