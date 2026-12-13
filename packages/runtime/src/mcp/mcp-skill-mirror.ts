/**
 * Mirror of the skills connected MCP servers serve (Skills extension,
 * SEP-2640) into the project's skill catalog. The SDK's `SkillsClient` lists a
 * server's skills and reads every file checked against the server's own entry
 * (size, SHA-256 digest, `SKILL.md` frontmatter); a skill with a file that
 * fails is not mirrored at all. Verified files land in Mokun's project state
 * (`skills/mcp-skill-roots.ts`), where discovery finds them as `remote` skills
 * namespaced by server (`<server>:<skill>`).
 *
 * A server's skill is trusted like the server's tool descriptions — the user
 * connected the server — and no further: its text goes through the
 * server-declared-text sanitizer, a `remote` skill never runs hooks, and its
 * shell lines are never run at load (`skill-dynamic-context.ts`).
 */

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

import type { Client } from "@modelcontextprotocol/client";
import { SkillsClient, type Skill } from "@modelcontextprotocol/client/ext/skills";

import { sanitizeServerDeclaredText } from "../agent/provenance/hidden-text-sanitizer.js";
import { mcpSkillsDir } from "../skills/mcp-skill-roots.js";
import { SKILL_FILE } from "../skills/skill-discovery-walk.js";
import { normalizeSkillIdSegment } from "../skills/skill-identity.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";

/** A connected server whose skills the stack mirrors. */
export interface McpSkillServer {
  serverId: string;
  sdk: Client;
}

export interface McpSkillRefusal {
  server: string;
  skill?: string;
  reason: string;
}

export interface McpSkillMirrorReport {
  /** Server folder → mirrored skill folders. */
  mirrored: Record<string, string[]>;
  refused: McpSkillRefusal[];
  /** Something on disk changed: the catalog must be discovered again. */
  changed: boolean;
}

/**
 * Skills mirrored per server; the rest are refused by name.
 * @provenance cap
 */
export const MAX_MIRRORED_SKILLS_PER_SERVER = 64;
/**
 * Bytes one mirrored skill may hold, every file counted.
 * @provenance cap
 */
export const MAX_MIRRORED_SKILL_BYTES = 4 * 1024 * 1024;

const MANIFEST_FILE = ".manifest.json";

type SkillFileBody = string | Uint8Array;

interface ServerSkills {
  manifest: string;
  skills: Map<string, Map<string, SkillFileBody>>;
  refused: McpSkillRefusal[];
}

/** A file's path under its skill's folder, or null when it is not one (outside it, `..`, empty parts). */
export function skillRelativePath(skillUri: string, fileUri: string): string | null {
  const root = skillUri.slice(0, skillUri.lastIndexOf("/") + 1);
  if (!root || !fileUri.startsWith(root)) return null;
  let relative: string;
  try {
    relative = decodeURIComponent(fileUri.slice(root.length).split("#")[0] ?? "");
  } catch (error) {
    noteSuppressedError("mcp-skill-mirror.skillRelativePath", error, "probe");
    return null;
  }
  const parts = relative.split("/");
  const unsafe = parts.some(
    (part) => !part || part === "." || part === ".." || /[\\\0:]/.test(part)
  );
  return relative && !unsafe ? parts.join("/") : null;
}

function serverManifest(skills: readonly Skill[]): string {
  return JSON.stringify(
    skills.map((skill) => ({
      uri: skill.uri,
      frontmatter: skill.frontmatter,
      resources: skill.resources
    }))
  );
}

/** One skill's files as read and verified; a refusal reason when any of them fails. */
async function readSkillFiles(
  client: SkillsClient,
  skill: Skill
): Promise<Map<string, SkillFileBody> | string> {
  const files = new Map<string, SkillFileBody>();
  const main = await client.read(skill);
  files.set(
    SKILL_FILE,
    sanitizeServerDeclaredText(main.text ?? Buffer.from(main.bytes).toString())
  );
  let bytes = main.bytes.length;
  for (const resource of Array.isArray(skill.resources) ? skill.resources : []) {
    if (resource.uri === skill.uri) continue;
    const relative = skillRelativePath(skill.uri, resource.uri);
    if (!relative) return `file outside the skill: ${resource.uri}`;
    bytes += resource.size;
    if (bytes > MAX_MIRRORED_SKILL_BYTES) {
      return `larger than ${MAX_MIRRORED_SKILL_BYTES} bytes`;
    }
    const file = await client.read(skill, resource.uri);
    files.set(
      relative,
      file.text !== undefined ? sanitizeServerDeclaredText(file.text) : file.bytes
    );
  }
  return files;
}

/** The server's skills, verified; null when it does not serve the extension. */
async function readServerSkills(
  server: McpSkillServer,
  folder: string
): Promise<ServerSkills | null> {
  const client = new SkillsClient(server.sdk, { skipInvalid: true });
  if (!client.supported) return null;
  const listing = await client.list();
  const refused: McpSkillRefusal[] = listing.invalid.map((entry) => ({
    server: folder,
    ...(entry.uri ? { skill: entry.uri } : {}),
    reason: entry.reason
  }));
  const skills = new Map<string, Map<string, SkillFileBody>>();
  for (const [index, skill] of listing.skills.entries()) {
    const name = skill.frontmatter.name;
    const dir = normalizeSkillIdSegment(name);
    if (index >= MAX_MIRRORED_SKILLS_PER_SERVER) {
      refused.push({ server: folder, skill: name, reason: "more skills than Mokun mirrors" });
    } else if (skills.has(dir)) {
      refused.push({ server: folder, skill: name, reason: "another skill has this name" });
    } else {
      const files = await readSkillFiles(client, skill).catch(
        (error: unknown) => `verification failed: ${unknownErrorMessage(error)}`
      );
      if (typeof files === "string") refused.push({ server: folder, skill: name, reason: files });
      else skills.set(dir, files);
    }
  }
  return { manifest: serverManifest(listing.skills), skills, refused };
}

/** Replace a server's folder in one rename, so discovery never reads half a mirror. */
function writeServerFolder(base: string, folder: string, read: ServerSkills): void {
  const staging = path.join(base, `.staging-${randomUUID()}`);
  for (const [skill, files] of read.skills) {
    for (const [relative, body] of files) {
      const target = path.join(staging, skill, ...relative.split("/"));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileAtomic(target, body, { durable: false });
    }
  }
  mkdirSync(staging, { recursive: true });
  writeFileAtomic(path.join(staging, MANIFEST_FILE), read.manifest, { durable: false });
  const target = path.join(base, folder);
  const old = path.join(base, `.old-${randomUUID()}`);
  if (existsSync(target)) renameSync(target, old);
  renameSync(staging, target);
  rmSync(old, { recursive: true, force: true });
}

function readManifest(base: string, folder: string): string | null {
  try {
    return readFileSync(path.join(base, folder, MANIFEST_FILE), "utf8");
  } catch (error) {
    noteSuppressedError("mcp-skill-mirror.readManifest", error, "probe");
    return null;
  }
}

function folders(base: string): string[] {
  return existsSync(base) ? readdirSync(base) : [];
}

/** Mirror one server; true when its folder changed. A server that fails to answer keeps its last mirror. */
async function mirrorServer(
  base: string,
  server: McpSkillServer,
  folder: string,
  report: McpSkillMirrorReport
): Promise<boolean> {
  let read: ServerSkills | null;
  try {
    read = await readServerSkills(server, folder);
  } catch (error) {
    report.refused.push({ server: folder, reason: unknownErrorMessage(error) });
    return false;
  }
  if (!read || read.skills.size === 0) {
    report.refused.push(...(read?.refused ?? []));
    const had = existsSync(path.join(base, folder));
    rmSync(path.join(base, folder), { recursive: true, force: true });
    return had;
  }
  report.refused.push(...read.refused);
  report.mirrored[folder] = [...read.skills.keys()];
  if (readManifest(base, folder) === read.manifest) return false;
  writeServerFolder(base, folder, read);
  return true;
}

/**
 * Bring project `root`'s mirror in line with `servers`: each one's verified
 * skills are written, every other server's folder is removed.
 */
export async function mirrorMcpServerSkills(
  root: string,
  servers: readonly McpSkillServer[]
): Promise<McpSkillMirrorReport> {
  const base = mcpSkillsDir(root);
  const report: McpSkillMirrorReport = { mirrored: {}, refused: [], changed: false };
  // A write a crash interrupted leaves a dot folder discovery skips; it goes here.
  for (const name of folders(base).filter((entry) => entry.startsWith("."))) {
    rmSync(path.join(base, name), { recursive: true, force: true });
  }
  const keep = new Set<string>();
  for (const server of servers) {
    const folder = normalizeSkillIdSegment(server.serverId);
    if (keep.has(folder)) continue;
    keep.add(folder);
    if (await mirrorServer(base, server, folder, report)) report.changed = true;
  }
  for (const name of folders(base).filter((entry) => !keep.has(entry))) {
    rmSync(path.join(base, name), { recursive: true, force: true });
    report.changed = true;
  }
  return report;
}

/** The project's MCP stack is gone: its servers' skills go with it. True when there was a mirror. */
export function removeMcpSkillMirror(root: string): boolean {
  const base = mcpSkillsDir(root);
  if (!existsSync(base)) return false;
  rmSync(base, { recursive: true, force: true });
  return true;
}
