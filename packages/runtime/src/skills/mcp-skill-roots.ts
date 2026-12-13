/**
 * Where the skills MCP servers serve (Skills extension, SEP-2640) sit on disk
 * for discovery: `<project state>/mcp-skills/<server>/<skill>/SKILL.md`. The
 * project's MCP stack writes them, verified, through `mcp/mcp-skill-mirror.ts`
 * and removes them when the server or the stack goes; discovery only reads.
 *
 * The folder is Mokun's volatile project state (`project-state-dir.ts`), so a
 * mirrored skill never lands in the project and never outlives its server.
 * Both sides resolve it with the default config dir: discovery has no other.
 */

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

import { projectStatePath } from "../project-state/project-state-dir.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { SKILL_FILE } from "./skill-discovery-walk.js";

export const MCP_SKILLS_STATE_ENTRY = "mcp-skills";

/** The mirror folder of project `root`. */
export function mcpSkillsDir(root: string): string {
  return projectStatePath(root, MCP_SKILLS_STATE_ENTRY);
}

export interface MirroredMcpSkill {
  /** The server's folder name, the namespace of its skills' ids (`<server>:<skill>`). */
  server: string;
  skillFile: string;
}

function childDirs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    noteSuppressedError("mcp-skill-roots.childDirs", error, "probe");
    return [];
  }
}

/** Every mirrored skill of project `root`, server by server. */
export function mirroredMcpSkills(root: string): MirroredMcpSkill[] {
  const base = mcpSkillsDir(root);
  return childDirs(base).flatMap((server) =>
    childDirs(path.join(base, server)).map((skill) => ({
      server,
      skillFile: path.join(base, server, skill, SKILL_FILE)
    }))
  );
}
