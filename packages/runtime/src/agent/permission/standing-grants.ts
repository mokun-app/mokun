/**
 * Every "always" the user gave, read from the stores that hold them: the shell
 * allowlist, the remembered folders, the sandbox widenings, the connector tools
 * and the site rules of the user's settings file. Nothing is decided here; the
 * settings pages list these and take them back.
 */

import path from "node:path";

import type {
  StandingGrant,
  StandingGrantRef,
  StandingGrants
} from "../../contracts/standing-grants-wire.js";
import {
  loadAllowedPathEntries,
  saveAllowedPathEntries,
  type AllowedPathEntry
} from "../../permissions/path-allowlist.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import {
  loadProjectSandboxGrants,
  removeProjectSandboxGrants
} from "../../permissions/project-sandbox-grants.js";
import { hostLabel } from "../../sandbox/network-policy.js";
import type { SandboxWidening } from "../../sandbox/types.js";
import { loadMcpAllowedTools, saveMcpAllowedTools } from "../../tools/mcp-allowlist-policy.js";
import { reviewAllowedCommands } from "../../tools/shell/shell-allowlist-review.js";
import {
  changeProjectCommands,
  keepShippedInside,
  loadAllowedCommands,
  loadProjectCommands,
  loadShippedEverywhere
} from "../../tools/shell/shell-allowlist-store.js";
import { canonicalizePath } from "../../utils/canonical-path.js";
import { resolveMcpRailTitle } from "../presentation/mcp-step-phrases.js";

/** Where grants are looked up: the config folder, and the project or none for the app. */
export interface GrantsPlace {
  configDir: string;
  project?: string | undefined;
}

export interface AppGrantsInput {
  configDir: string;
  /** The folder general chats run in: they belong to no project, so the app lists their grants. */
  generalChatsRoot?: string | undefined;
  /** The allow rules of the user's settings file. */
  userAllowRules: readonly string[];
}

function commandGrants(prefixes: readonly string[], alsoAllowed: readonly string[] = []) {
  return reviewAllowedCommands(prefixes, alsoAllowed).map(
    ({ prefix, origin, cleanup, coveredBy }): StandingGrant => ({
      kind: "command",
      value: prefix,
      ...(origin === "shipped" ? { shipped: true as const } : {}),
      ...(cleanup ? { cleanup } : {}),
      ...(coveredBy ? { coveredBy } : {})
    })
  );
}

function sameProject(entry: AllowedPathEntry, project: string | undefined): boolean {
  if (entry.project === undefined || project === undefined) return entry.project === project;
  return canonicalizePath(entry.project) === canonicalizePath(project);
}

function folderGrants({ configDir, project }: GrantsPlace): StandingGrant[] {
  return loadAllowedPathEntries(configDir)
    .filter((entry) => sameProject(entry, project))
    .map(({ pathPrefix, access }) => ({ kind: "folder", value: pathPrefix, access }));
}

function sandboxGrants(configDir: string, project: string): StandingGrant[] {
  const { hosts, credentialFiles } = loadProjectSandboxGrants(configDir, project);
  const root = canonicalizePath(project);
  return [
    ...hosts.map((host): StandingGrant => ({
      kind: "host",
      value: host,
      ...(hostLabel(host) === host ? {} : { label: hostLabel(host) })
    })),
    ...credentialFiles.map((file): StandingGrant => ({
      kind: "credential",
      value: file,
      label: path.relative(root, file)
    }))
  ];
}

/** A `browser(…)` allow rule as a website; other rules stay rules. */
function siteGrant(raw: string): StandingGrant | undefined {
  const pattern = parsePermissionRule(raw, "allow", "user")?.pattern;
  if (pattern?.kind !== "domain" || !raw.startsWith("browser(")) return undefined;
  return {
    kind: "site",
    value: raw,
    label: pattern.port ? `${pattern.host}:${pattern.port}` : pattern.host,
    access: pattern.control ? "write" : "read"
  };
}

/** Whether a rule of the user's settings file is listed as a website, so no other list repeats it. */
export function isSiteGrantRule(raw: string): boolean {
  return siteGrant(raw) !== undefined;
}

function projectOnly(configDir: string, project: string): StandingGrant[] {
  const everywhere = loadAllowedCommands(configDir);
  return [
    ...commandGrants(loadProjectCommands(configDir, project), everywhere).toReversed(),
    ...folderGrants({ configDir, project }).toReversed(),
    ...sandboxGrants(configDir, project).toReversed()
  ];
}

/** The user's grants for every project, without the shipped commands. */
function everywhereGrants(input: AppGrantsInput): StandingGrant[] {
  const { configDir } = input;
  const outside = loadShippedEverywhere(configDir).map((prefix): StandingGrant => ({
    kind: "command",
    value: prefix,
    outsideProjects: true
  }));
  const own = commandGrants(loadAllowedCommands(configDir)).filter((grant) => !grant.shipped);
  const tools = loadMcpAllowedTools(configDir).map((tool): StandingGrant => ({
    kind: "connectorTool",
    value: tool,
    label: resolveMcpRailTitle(tool)
  }));
  const sites = input.userAllowRules.flatMap((raw) => siteGrant(raw) ?? []);
  return [
    ...[...outside, ...own].toReversed(),
    ...folderGrants({ configDir }).toReversed(),
    ...tools,
    ...sites.toReversed()
  ];
}

export function listAppGrants(input: AppGrantsInput): StandingGrants {
  const { configDir, generalChatsRoot } = input;
  const general = generalChatsRoot ? projectOnly(configDir, generalChatsRoot) : [];
  return {
    grants: [
      ...everywhereGrants(input),
      ...general.map((grant): StandingGrant => ({ ...grant, generalChats: true })),
      ...commandGrants(loadAllowedCommands(configDir)).filter((grant) => grant.shipped)
    ]
  };
}

export function listProjectGrants(input: AppGrantsInput & { project: string }): StandingGrants {
  return {
    grants: projectOnly(input.configDir, input.project),
    everywhere: everywhereGrants(input).length
  };
}

/** What a revoke leaves to the owners of live state: the settings object, the rules file, the open chats. */
export interface RevokedElsewhere {
  /** Prefixes of the app's list. */
  commands: string[];
  /** Rules of the user's settings file. */
  siteRules: string[];
  /** What the open chats of the project must stop reaching. */
  widening: SandboxWidening;
}

/** Takes grants back in every store that is only a file; what lives elsewhere is returned. */
export function revokeStoredGrants(
  { configDir, project }: GrantsPlace,
  grants: readonly StandingGrantRef[]
): RevokedElsewhere {
  const of = (kind: StandingGrantRef["kind"]): string[] =>
    grants.filter((grant) => grant.kind === kind).map((grant) => grant.value);
  const commands = grants.filter((grant) => grant.kind === "command");
  const widening = { hosts: of("host"), credentialFiles: of("credential") };
  if (project !== undefined) {
    if (commands.length > 0) changeProjectCommands(configDir, project, { remove: of("command") });
    if (widening.hosts.length + widening.credentialFiles.length > 0) {
      removeProjectSandboxGrants(configDir, project, widening);
    }
  }
  const folders = of("folder");
  if (folders.length > 0) {
    saveAllowedPathEntries(
      configDir,
      loadAllowedPathEntries(configDir).filter(
        (entry) => !(folders.includes(entry.pathPrefix) && sameProject(entry, project))
      )
    );
  }
  if (project !== undefined) return { commands: [], siteRules: [], widening };
  const tools = of("connectorTool");
  if (tools.length > 0) {
    saveMcpAllowedTools(
      configDir,
      loadMcpAllowedTools(configDir).filter((tool) => !tools.includes(tool))
    );
  }
  const shippedOutside = new Set(loadShippedEverywhere(configDir));
  const narrowed = commands.filter((grant) => !grant.shipped && shippedOutside.has(grant.value));
  if (narrowed.length > 0) {
    keepShippedInside(
      configDir,
      narrowed.map((grant) => grant.value)
    );
  }
  return {
    commands: commands.filter((grant) => !narrowed.includes(grant)).map((grant) => grant.value),
    siteRules: of("site"),
    widening
  };
}
