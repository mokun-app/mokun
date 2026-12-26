/**
 * Export a "Share my setup" bundle (`setup-bundle-format.ts`).
 *
 * Two calls, like a 409: the first returns every secret finding; when one
 * needs a decision the file is NOT written until the caller sends a decision
 * (include / exclude) for each. Blocked findings (MCP credentials) never need
 * one — those values are always left out.
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { userHooksPath } from "../agent/hooks/hook-layers.js";
import { normalizeHooksConfig } from "../agent/hooks/project-hooks.js";
import { parseFrontmatter } from "../skills/frontmatter-parser.js";
import { normalizeSkillDirName } from "../utils/skill-identity.js";
import { scanSkillPackageSymlinks } from "../skills/skill-package-links.js";
import {
  SETUP_BUNDLE_MANIFEST,
  SETUP_BUNDLE_SCHEMA_VERSION,
  setupItemId,
  type SetupBundleManifest,
  type SetupMcpServer
} from "./setup-bundle-format.js";
import {
  isExcluded,
  listBundleFiles,
  sanitizeSetupMcpServer,
  scanItemFiles,
  undecidedFindings,
  type SetupSecretDecision,
  type SetupSecretFinding
} from "./setup-bundle-secrets.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";
import { makeHostStagingDirSync } from "../platform/host-staging.js";
import { zipDirectorySync } from "../utils/zip-archive.js";

export interface SetupSkillCandidate {
  id: string;
  name: string;
  description?: string;
  sourceDir: string;
}

export interface SetupExportCandidates {
  skills: SetupSkillCandidate[];
  commands: Array<{ name: string; path: string }>;
  agents: Array<{ name: string; path: string }>;
  mcpServers: SetupMcpServer[];
  hooks?: { path: string; commandCount: number };
}

export interface SetupExportSelection {
  /** Skill ids. */
  skills?: string[];
  commands?: string[];
  agents?: string[];
  mcpServers?: string[];
  hooks?: boolean;
}

export interface ExportSetupBundleInput {
  candidates: SetupExportCandidates;
  selection: SetupExportSelection;
  /** Omitted = a check only: the findings, nothing written (clients ask before the save dialog). */
  destinationPath?: string;
  name?: string;
  decisions?: Record<string, SetupSecretDecision>;
}

export type ExportSetupBundleResult =
  | { status: "needs_decisions" | "ready"; findings: SetupSecretFinding[] }
  | {
      status: "written";
      destinationPath: string;
      bytes: number;
      counts: {
        skills: number;
        commands: number;
        agents: number;
        mcpServers: number;
        hooks: boolean;
      };
      findings: SetupSecretFinding[];
    };

function markdownFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir)
      .filter((file) => file.endsWith(".md"))
      .sort();
  } catch (error) {
    console.warn(`[setup] cannot list ${dir}: ${unknownErrorMessage(error)}`);
    return [];
  }
}

function hookCommandCount(file: string): number {
  try {
    const config = normalizeHooksConfig(JSON.parse(readFileSync(file, "utf8")));
    return Object.values(config.hooks ?? {}).reduce(
      (sum, groups) => sum + (groups ?? []).reduce((n, group) => n + group.hooks.length, 0),
      0
    );
  } catch (error) {
    noteSuppressedError("setup-bundle-export.hookCommandCount", error, "probe");
    return 0; // unreadable hooks file: nothing to share
  }
}

/**
 * What can travel: the given skills and MCP servers (the host knows those),
 * plus the user's command files, agent definitions and hooks from `configDir`.
 */
export function listSetupExportCandidates(input: {
  configDir: string;
  skills: SetupSkillCandidate[];
  mcpServers: SetupMcpServer[];
}): SetupExportCandidates {
  const commandsDir = path.join(input.configDir, "commands");
  const agentsDir = path.join(input.configDir, "agents");
  const agents = markdownFiles(agentsDir).map((file) => {
    const filePath = path.join(agentsDir, file);
    let name = file.slice(0, -3);
    try {
      const meta = parseFrontmatter(readFileSync(filePath, "utf8")).meta;
      if (typeof meta["name"] === "string" && meta["name"].trim()) name = meta["name"].trim();
    } catch (error) {
      console.warn(`[setup] cannot read ${filePath}: ${unknownErrorMessage(error)}`);
    }
    return { name, path: filePath };
  });
  const hooksFile = userHooksPath(input.configDir);
  const commandCount = existsSync(hooksFile) ? hookCommandCount(hooksFile) : 0;
  return {
    skills: input.skills,
    commands: markdownFiles(commandsDir).map((file) => ({
      name: file.slice(0, -3),
      path: path.join(commandsDir, file)
    })),
    agents,
    mcpServers: input.mcpServers,
    ...(commandCount > 0 ? { hooks: { path: hooksFile, commandCount } } : {})
  };
}

interface PlannedFileItem {
  kind: "skill" | "command" | "agent";
  name: string;
  description?: string;
  root: string;
  files: string[];
  /** Folder (skill) or file (command/agent) path inside the bundle. */
  bundlePath: string;
}

function uniqueSkillDir(name: string, taken: Set<string>): string {
  let base: string;
  try {
    base = normalizeSkillDirName(name);
  } catch {
    base = "skill";
  }
  let dir = base;
  for (let n = 2; taken.has(dir); n += 1) dir = `${base}-${n}`;
  taken.add(dir);
  return `skills/${dir}`;
}

function planFileItems(input: ExportSetupBundleInput): PlannedFileItem[] {
  const { candidates, selection } = input;
  const items: PlannedFileItem[] = [];
  const takenDirs = new Set<string>();
  for (const skill of candidates.skills.filter((s) => selection.skills?.includes(s.id))) {
    const escaping = scanSkillPackageSymlinks(skill.sourceDir).filter((link) => link.escapes);
    if (escaping.length > 0) {
      throw new Error(`Skill "${skill.name}" links outside its folder and cannot be shared.`);
    }
    items.push({
      kind: "skill",
      name: skill.name,
      ...(skill.description ? { description: skill.description } : {}),
      root: skill.sourceDir,
      files: listBundleFiles(skill.sourceDir).filter((rel) => !rel.startsWith(".mokun-skill-")),
      bundlePath: uniqueSkillDir(skill.name, takenDirs)
    });
  }
  for (const kind of ["command", "agent"] as const) {
    const list = kind === "command" ? candidates.commands : candidates.agents;
    const picked = kind === "command" ? selection.commands : selection.agents;
    for (const entry of list.filter((e) => picked?.includes(e.name))) {
      const file = path.basename(entry.path);
      items.push({
        kind,
        name: entry.name,
        root: path.dirname(entry.path),
        files: [file],
        bundlePath: `${kind}s/${file}`
      });
    }
  }
  return items;
}

function collectExportFindings(
  input: ExportSetupBundleInput,
  fileItems: PlannedFileItem[],
  hooks: SetupExportCandidates["hooks"]
) {
  const findings: SetupSecretFinding[] = fileItems.flatMap((item) =>
    scanItemFiles(item.kind, item.name, item.root, item.files)
  );
  if (hooks) {
    findings.push(
      ...scanItemFiles("hooks", "", path.dirname(hooks.path), [path.basename(hooks.path)])
    );
  }
  const servers = input.candidates.mcpServers
    .filter((server) => input.selection.mcpServers?.includes(server.name))
    .map((server) => sanitizeSetupMcpServer(server));
  for (const entry of servers) findings.push(...entry.findings);
  return { findings, servers };
}

function isLocationExcluded(
  decisions: ExportSetupBundleInput["decisions"],
  itemId: string,
  location: string
): boolean {
  return isExcluded(decisions, `${itemId}#${location}`);
}

function isItemDropped(
  findings: SetupSecretFinding[],
  decisions: ExportSetupBundleInput["decisions"],
  itemId: string
): boolean {
  return findings.some(
    (f) =>
      f.itemId === itemId &&
      !f.blocked &&
      f.kind !== "skill" &&
      isLocationExcluded(decisions, itemId, f.location)
  );
}

/** Copies the kept files of each picked item into `staging` and lists the item in the manifest. */
function stageFileItems(
  staging: string,
  fileItems: PlannedFileItem[],
  findings: SetupSecretFinding[],
  decisions: ExportSetupBundleInput["decisions"],
  manifest: SetupBundleManifest
): void {
  for (const item of fileItems) {
    const itemId = setupItemId(item.kind, item.name);
    if (
      item.kind === "skill"
        ? isLocationExcluded(decisions, itemId, "SKILL.md")
        : isItemDropped(findings, decisions, itemId)
    )
      continue;
    for (const rel of item.files) {
      if (item.kind === "skill" && isLocationExcluded(decisions, itemId, rel)) continue;
      const dest =
        item.kind === "skill"
          ? path.join(staging, ...item.bundlePath.split("/"), ...rel.split("/"))
          : path.join(staging, ...item.bundlePath.split("/"));
      mkdirSync(path.dirname(dest), { recursive: true });
      copyFileSync(path.join(item.root, ...rel.split("/")), dest);
    }
    if (item.kind === "skill") {
      manifest.skills.push({
        name: item.name,
        dir: item.bundlePath,
        ...(item.description ? { description: item.description } : {})
      });
    } else {
      manifest[item.kind === "command" ? "commands" : "agents"].push({
        name: item.name,
        file: item.bundlePath
      });
    }
  }
}

export function exportSetupBundle(input: ExportSetupBundleInput): ExportSetupBundleResult {
  const destinationPath = input.destinationPath;
  if (destinationPath !== undefined && !path.isAbsolute(destinationPath)) {
    throw new Error("destinationPath must be an absolute path");
  }
  const fileItems = planFileItems(input);
  const hooks = input.selection.hooks ? input.candidates.hooks : undefined;
  const { findings, servers } = collectExportFindings(input, fileItems, hooks);

  if (undecidedFindings(findings, input.decisions).length > 0) {
    return { status: "needs_decisions", findings };
  }
  if (destinationPath === undefined) return { status: "ready", findings };
  const decisions = input.decisions;
  const staging = makeHostStagingDirSync("mokun-setup-export-");
  try {
    const manifest: SetupBundleManifest = {
      schemaVersion: SETUP_BUNDLE_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      ...(input.name?.trim() ? { name: input.name.trim() } : {}),
      skills: [],
      commands: [],
      agents: [],
      mcpServers: []
    };
    stageFileItems(staging, fileItems, findings, decisions, manifest);
    for (const entry of servers) {
      if (!isItemDropped(findings, decisions, setupItemId("mcp", entry.server.name)))
        manifest.mcpServers.push(entry.server);
    }
    if (hooks && !isItemDropped(findings, decisions, "hooks")) {
      copyFileSync(hooks.path, path.join(staging, "hooks.json"));
      manifest.hooks = { file: "hooks.json", commandCount: hooks.commandCount };
    }
    writeFileSync(
      path.join(staging, SETUP_BUNDLE_MANIFEST),
      `${JSON.stringify(manifest, null, 2)}\n`,
      "utf8"
    );
    mkdirSync(path.dirname(destinationPath), { recursive: true });
    zipDirectorySync(staging, destinationPath);
    return {
      status: "written",
      destinationPath,
      bytes: statSync(destinationPath).size,
      counts: {
        skills: manifest.skills.length,
        commands: manifest.commands.length,
        agents: manifest.agents.length,
        mcpServers: manifest.mcpServers.length,
        hooks: manifest.hooks !== undefined
      },
      findings
    };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
