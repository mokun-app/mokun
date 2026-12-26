import path from "node:path";

import {
  readActiveSkillFile,
  resolveActiveSkillForPath,
  resolveActiveSkillPath
} from "../../../skills/skill-path-resolve.js";
import { type SkillPathLookup } from "../../../utils/skill-grant-roots.js";
import { skillPathFailureMessage } from "../../../skills/skill-path-suggest.js";
import {
  mediumEntryOpen,
  type DesignMediumEntryDeps
} from "../../../design/design-medium-entry.js";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import type { HandlerWriteContext } from "./tool-write-context.js";
import { copySkillPackagePath } from "./skill-file-copy-handler.js";
import {
  primaryWriteGrantPath,
  resolveWorkspaceGrants,
  type SandboxRootSource
} from "../../sandbox-roots.js";
import { SKILL_LOADER_TOOL_NAMES } from "../../skill-loader-tool-names.js";

/** The verdict of a `load_skill`, with the delimited body (`skill-history.ts`) when it fit the budget. */
export interface SkillLoadAck {
  success: boolean;
  skillId?: string;
  skillName?: string;
  sourceDir?: string;
  message: string;
  body?: string;
}

export interface SkillLoaderToolDeps extends SandboxRootSource {
  workspaceRoot?: string;
  chatDeliverableScope?: ChatDeliverableScope | null;
  /** The active skill owns its deliverable: a copy is not re-rooted under `artifacts/`. */
  skillOwnsOutput?: boolean;
  enableMcpServerForTask?: (server: string, reason?: string) => Promise<string>;
  loadSkill?: (skillIdOrName: string) => SkillLoadAck | Promise<SkillLoadAck>;
  getActiveSkillPaths?: () => SkillPathLookup[];
  /** Active skills plus the ones a tool result opened; `read_skill_file` reads these. */
  getReadableSkillPaths?: () => SkillPathLookup[];
  /** Set when the chat can open a design skill through `get_artifact_craft`. */
  designMediumEntry?: Pick<DesignMediumEntryDeps, "enabled" | "servingClass">;
  noteSkillFileRead?: (relativePath: string) => string | null;
}

async function enableMcpServer(
  args: Record<string, unknown>,
  deps: SkillLoaderToolDeps
): Promise<string> {
  const server = typeof args.server === "string" ? args.server.trim() : "";
  const reason = typeof args.reason === "string" ? args.reason.trim() : undefined;
  if (!server) throw new Error("enable_mcp_server requires server");
  if (!deps.enableMcpServerForTask) {
    return JSON.stringify({
      success: false,
      error: "MCP lazy loading is not available in this runtime."
    });
  }
  return await deps.enableMcpServerForTask(server, reason);
}

/** `load_skill`: the verdict, followed by the skill's body when it fit the budget. */
async function loadSkillForCall(
  args: Record<string, unknown>,
  deps: SkillLoaderToolDeps
): Promise<string> {
  const skillId =
    typeof args.skill_id === "string"
      ? args.skill_id.trim()
      : typeof args.name === "string"
        ? args.name.trim()
        : "";
  if (!skillId) throw new Error("load_skill requires skill_id");
  if (!deps.loadSkill) {
    return JSON.stringify({
      success: false,
      error: "Skill loading is not available in this runtime."
    });
  }
  const { body, ...result } = await deps.loadSkill(skillId);
  // The body is the tool result, so it lands in history where the skill was
  // loaded and the request prefix stays untouched.
  if (!result.success) return JSON.stringify(result);
  return body
    ? `${result.message}\n\n${body}`
    : `${result.message}\nIts instructions could not be placed in the conversation (budget or unreadable file): read SKILL.md with read_skill_file.`;
}

/** Dispatch skill/MCP lazy-loading tools. Returns null when `name` is not handled here. */
export async function handleSkillLoaderTool(
  name: string,
  args: Record<string, unknown>,
  deps: SkillLoaderToolDeps,
  writes?: Pick<HandlerWriteContext, "beforeWrite">
): Promise<string | null> {
  if (!SKILL_LOADER_TOOL_NAMES.has(name)) return null;

  if (name === "enable_mcp_server") return enableMcpServer(args, deps);

  if (name === "load_skill") return loadSkillForCall(args, deps);

  const relativePath = typeof args.path === "string" ? args.path.trim() : "";
  if (!relativePath) throw new Error("read_skill_file requires path");
  const activeSkills = (deps.getReadableSkillPaths ?? deps.getActiveSkillPaths)?.() ?? [];
  if (activeSkills.length === 0) {
    return JSON.stringify({
      success: false,
      error:
        "No skill is active for this turn. Load a skill first, then read its linked files." +
        (mediumEntryOpen(deps.designMediumEntry)
          ? " A design skill's files open again when you call get_artifact_craft with its medium."
          : "")
    });
  }
  // Any spelling `load_skill` accepts (id, display name, bare plugin name)
  // resolves in `resolveActiveSkillPath`; no case folding here. Without a
  // `skill_id` the package that holds the path is meant.
  const skillKey = typeof args.skill_id === "string" ? args.skill_id.trim() : "";
  const to = typeof args.to === "string" ? args.to.trim() : "";
  let skill: SkillPathLookup | undefined;
  try {
    skill = skillKey
      ? resolveActiveSkillPath(skillKey, activeSkills)
      : resolveActiveSkillForPath(relativePath, activeSkills);
    if (to && isGuidanceFile(relativePath)) {
      // Guidance is meant to be read; a copy would also clutter the deliverable.
      const text = readSkillFileText(skill, relativePath, args, activeSkills, deps);
      return `${text}\n\n${GUIDANCE_NOT_COPIED_NOTE}`;
    }
    if (to) {
      if (!writes || !deps.workspaceRoot) {
        return JSON.stringify({
          success: false,
          error: "Copying a skill file is not available in this runtime."
        });
      }
      return copySkillPackagePath(skill, relativePath, to, {
        workspaceRoot: deps.workspaceRoot,
        grants: resolveWorkspaceGrants(deps),
        deliverableScope: deps.chatDeliverableScope ?? null,
        skillOwnsOutput: deps.skillOwnsOutput === true,
        beforeWrite: writes.beforeWrite
      });
    }
    return readSkillFileText(skill, relativePath, args, activeSkills, deps);
  } catch (err) {
    return JSON.stringify({
      success: false,
      error: skillPathFailureMessage(err, relativePath, skill ? [skill] : activeSkills)
    });
  }
}

const GUIDANCE_NOT_COPIED_NOTE =
  "Note: guidance files (.md) are read, not copied — this is the file's text, nothing was written to `to`.";

function isGuidanceFile(relativePath: string): boolean {
  return path.extname(relativePath).toLowerCase() === ".md";
}

function readSkillFileText(
  skill: SkillPathLookup,
  relativePath: string,
  args: Record<string, unknown>,
  activeSkills: SkillPathLookup[],
  deps: SkillLoaderToolDeps
): string {
  const offsetBytes =
    typeof args.offset_bytes === "number" && Number.isFinite(args.offset_bytes)
      ? Math.max(0, Math.floor(args.offset_bytes))
      : undefined;
  const projectDir = primaryWriteGrantPath(deps) ?? deps.workspaceRoot;
  const content = readActiveSkillFile(skill.id, relativePath, activeSkills, {
    ...(offsetBytes !== undefined ? { offsetBytes } : {}),
    ...(projectDir ? { projectDir } : {})
  });
  const hint = deps.noteSkillFileRead?.(relativePath) ?? null;
  return hint ? `${content}\n\n${hint}` : content;
}
