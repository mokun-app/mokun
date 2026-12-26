// ── Agent catalog (GUI server) ──────────────────────────────────────────────
// Which agents a chat project sees and where their runs live. The definition
// files are the runtime's (`loadAgentCatalog`); this resolves projects and
// scopes: project agents run in their project, app-wide (`user`) agents in the
// shared chat space. Chat mode still offers no `spawn_subagent`.
import {
  loadAgentCatalog,
  type AgentCatalog,
  type AgentCatalogEntry
} from "../sub-agent/agent-definitions.js";
import type { AgentHomeParam, AgentHomeRefusal } from "./agents-wire.js";
import type { SkillService } from "../../skills/service.js";

import {
  chatWorkspaceDir,
  findChatProject,
  readChatProjectIndex
} from "../../chat/chat-project-index.js";
import { SHARED_CHAT_PROJECT_ID } from "../../workspace/chat-session-layout.js";
import type { ProjectRecord } from "../../chat/chat-project-types.js";
import { isArchivedProject } from "../../chat/chat-project-archive.js";

export interface AgentProject {
  projectId: string;
  root: string;
}

export interface CatalogHost {
  configDir: string;
  workspaceRoot: string;
  isChatMode: boolean;
}
/** The skills a trust digest pins are looked up where the host has a skill service. */
export interface TrustHost {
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
export function homeSkills(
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

export function agentTitle(entry: Pick<AgentCatalogEntry, "title" | "name">): string {
  return entry.title ?? entry.name;
}
