// ── One-time move of the shared space's connectors and skills to the app ────
// Skills and connectors are app-global. Before that, the chat runtime's shared
// space (`Chat Workspace`) held the ones the Settings pages added. They move to
// the app's own config once (`MARKER_STEP`): the user added them there, so a
// moved connector needs no new trust prompt. Only what the repo-trust gate
// already lets run moves; a pending, blocked or reserved entry stays where it
// is, so no approval is ever widened. A name the app already has wins; the
// shared one is kept under a suffixed name and reported. Chat projects and code
// workspaces keep their own files.
import fs from "node:fs";
import path from "node:path";

import {
  getMokunGlobalChatSkillsInstallDir,
  getMokunGlobalSkillsInstallDir,
  mcpServerLaunchDigest,
  noteSuppressedError,
  readMcpConfigDocument,
  readProjectMcpTrust,
  unknownErrorMessage,
  updateFileAtomic,
  workspaceTrustKey
} from "@mokun/runtime";

import { BUNDLED_MCP_SERVER_NAMES } from "./bundled-mcp.js";
import { markMigrated, readMarker } from "./app-switches-migration.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

const MARKER_STEP = "#connectors-skills";

type Host = Pick<GuiRuntimeContext, "configDir" | "workspaceRoot" | "isChatMode">;
type Server = NonNullable<ReturnType<typeof readMcpConfigDocument>>["servers"][number];

const digestOf = (server: Server, root?: string): string => mcpServerLaunchDigest(server, root);

function readServers(file: string): Server[] | undefined {
  try {
    return readMcpConfigDocument(JSON.parse(fs.readFileSync(file, "utf8")))?.servers;
  } catch (error) {
    noteSuppressedError("shared-space-migration.readServers", error, "probe");
    return undefined;
  }
}

/** The shared space's config files: the project file and every drop-in fragment. */
function sharedConfigFiles(root: string): string[] {
  const dropIns = path.join(root, ".mokun", "mcp.d");
  let fragments: string[] = [];
  try {
    fragments = fs
      .readdirSync(dropIns)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => path.join(dropIns, name));
  } catch (error) {
    noteSuppressedError("shared-space-migration.dropIns", error, "probe");
  }
  return [path.join(root, ".mokun", "mcp.json"), ...fragments];
}

function movable(host: Host, servers: Server[]): Server[] {
  const trust = readProjectMcpTrust(host.configDir, host.workspaceRoot);
  return servers.filter(
    (server) =>
      !BUNDLED_MCP_SERVER_NAMES.has(server.name) &&
      !trust.blockedNames.has(server.name) &&
      trust.trustedLaunches.get(server.name) === digestOf(server, host.workspaceRoot)
  );
}

/** Add `moved` to the app's config; the final name of each (a clash gets a suffix). */
function addToGlobal(configDir: string, moved: Server[]): Map<Server, string | null> {
  const outcome = new Map<Server, string | null>();
  updateFileAtomic(path.join(configDir, "mcp.json"), (current) => {
    const doc = (current ? readMcpConfigDocument(JSON.parse(current)) : undefined) ?? {
      schemaVersion: "1.0.0",
      servers: []
    };
    const names = new Set(doc.servers.map((server) => server.name));
    for (const server of moved) {
      const twin = doc.servers.find((entry) => entry.name === server.name);
      if (twin && digestOf(twin) === digestOf(server)) {
        outcome.set(server, null);
        continue;
      }
      let name = server.name;
      for (let n = 1; names.has(name); n++) name = `${server.name}-shared${n > 1 ? n : ""}`;
      names.add(name);
      doc.servers.push({ ...server, name });
      outcome.set(server, name);
    }
    return doc.servers.length > 0 ? JSON.stringify(doc, null, 2) : undefined;
  });
  return outcome;
}

function dropFromFile(file: string, gone: Set<string>): void {
  updateFileAtomic(file, (current) => {
    if (current === undefined) return undefined;
    const doc = readMcpConfigDocument(JSON.parse(current));
    if (!doc) return undefined;
    const kept = doc.servers.filter((server) => !gone.has(server.name));
    if (kept.length === doc.servers.length) return undefined;
    if (kept.length === 0 && file.includes(`${path.sep}mcp.d${path.sep}`)) {
      fs.rmSync(file, { force: true });
      return undefined;
    }
    return JSON.stringify({ ...doc, servers: kept }, null, 2);
  });
}

function migrateConnectors(host: Host): void {
  for (const file of sharedConfigFiles(host.workspaceRoot)) {
    const servers = readServers(file);
    if (!servers) continue;
    const moved = movable(host, servers);
    if (moved.length === 0) continue;
    const outcome = addToGlobal(host.configDir, moved);
    for (const [server, name] of outcome) {
      if (name && name !== server.name) {
        console.warn(
          `[migration] connector "${server.name}" of the shared space clashes with the app's; kept as "${name}"`
        );
      }
    }
    dropFromFile(file, new Set(moved.map((server) => server.name)));
  }
}

/** Move one directory; a clash keeps the app's copy and renames the shared one. */
function moveDir(from: string, to: string): void {
  let target = to;
  for (let n = 1; fs.existsSync(target); n++) target = `${to}-shared${n > 1 ? n : ""}`;
  if (target !== to)
    console.warn(
      `[migration] skill "${path.basename(from)}" clashes; kept as "${path.basename(target)}"`
    );
  try {
    fs.renameSync(from, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
    fs.cpSync(from, target, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

function migrateSkills(host: Host): void {
  const globalSkills = getMokunGlobalSkillsInstallDir();
  const pairs: [string, string][] = [
    ["skills", globalSkills],
    ["skills-chat", getMokunGlobalChatSkillsInstallDir()],
    ["skills-code", path.join(path.dirname(globalSkills), "skills-code")]
  ];
  for (const [rel, target] of pairs) {
    const source = path.join(host.workspaceRoot, ".mokun", rel);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(source, { withFileTypes: true });
    } catch (error) {
      noteSuppressedError("shared-space-migration.skillsDir", error, "probe");
      continue;
    }
    fs.mkdirSync(target, { recursive: true });
    for (const entry of entries) {
      if (entry.isDirectory())
        moveDir(path.join(source, entry.name), path.join(target, entry.name));
    }
  }
}

/** Chat runtime start: the shared space's connectors and skills become the app's, once. */
export function migrateSharedSpace(host: Host): void {
  if (!host.isChatMode) return;
  const key = workspaceTrustKey(host.workspaceRoot) + MARKER_STEP;
  if (readMarker(host.configDir).roots?.[key]) return;
  try {
    migrateConnectors(host);
    migrateSkills(host);
    markMigrated(host.configDir, key);
  } catch (error) {
    // Unmarked: the next start continues; what already moved is not moved twice.
    noteSuppressedError("shared-space-migration", error);
    console.warn(`[migration] shared space not fully moved: ${unknownErrorMessage(error)}`);
  }
}
