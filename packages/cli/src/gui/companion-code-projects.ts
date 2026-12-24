// ── The code projects a phone may open ─────────────────────────────────────
// What `listCodeProjects` answers on the phone's gateway: each repo that has code
// conversations and still exists, most recently used first, by the id its `/code/<projectId>/` base path carries and its folder
// name, with whether the Mac's code runtime for it is up. No path, no branch. Nothing
// at all while the Mac's "Allow code chats from your phone" switch is off. `wakeCodeProject`
// asks the Mac app, through the companion access store's wake queue, to start a project's
// runtime: only the Mac's admin route reads the repo root queued with it.
import { existsSync } from "node:fs";
import path from "node:path";

import { isOnUnmountedVolume } from "@mokun/core";
import { listSessions, type CompanionAccess, type IpcServerDeps } from "@mokun/runtime";

import { classifyChatSession } from "./chat-project-context.js";
import { findPhoneListenerLease } from "./lease.js";
import { canonicalizePath } from "./lockfile.js";

type CodeProjects = Awaited<ReturnType<NonNullable<IpcServerDeps["listCodeProjects"]>>>;

/** The gateway's view: the config dir the session store lives in, and the companion access store. */
interface WakeContext {
  configDir: string;
  companionAccess: CompanionAccess | undefined;
}
type WakeResult = Awaited<ReturnType<NonNullable<IpcServerDeps["wakeCodeProject"]>>>;

const hasLease = (projectId: string): boolean => findPhoneListenerLease(projectId, "code") !== null;

/**
 * What a code conversation's repo is to a runtime: `served`; `unmounted` (its volume is not
 * there now); `none` for a folder deleted or moved, a path of another account on an older
 * Mac, and Mokun's own data folder, which is never a repo the user works in.
 */
export function codeRootState(root: string, configDir: string): "served" | "unmounted" | "none" {
  const data = canonicalizePath(configDir).toLowerCase();
  const folder = canonicalizePath(root).toLowerCase();
  if (folder === data || folder.startsWith(data + path.sep)) return "none";
  if (existsSync(root)) return "served";
  return isOnUnmountedVolume(root) ? "unmounted" : "none";
}

export function isServableCodeRoot(root: string, configDir: string): boolean {
  return codeRootState(root, configDir) === "served";
}

interface StoredCodeProject {
  projectId: string;
  name: string;
  workspace: string;
  /** Unix ms of the repo's newest conversation. */
  lastActive: number;
}

/** Each servable repo with code conversations, by project id, newest activity first. */
function storedCodeProjects(configDir: string): Map<string, StoredCodeProject> {
  const byId = new Map<string, StoredCodeProject>();
  const servable = new Map<string, boolean>();
  for (const meta of listSessions()) {
    const recorded = classifyChatSession(meta.workspaceRoot, configDir);
    if (recorded.kind !== "code" || !meta.workspaceRoot) continue;
    const root = meta.workspaceRoot;
    if (!servable.has(root)) servable.set(root, isServableCodeRoot(root, configDir));
    if (!servable.get(root)) continue;
    const lastActive = Number(meta.updatedAt) || 0;
    const known = byId.get(recorded.projectId);
    if (known) {
      known.lastActive = Math.max(known.lastActive, lastActive);
      continue;
    }
    byId.set(recorded.projectId, {
      projectId: recorded.projectId,
      name: recorded.projectName,
      workspace: canonicalizePath(root),
      lastActive
    });
  }
  // Newest first; the name breaks a tie so the order never depends on read order.
  return new Map(
    [...byId].sort(([, a], [, b]) => b.lastActive - a.lastActive || a.name.localeCompare(b.name))
  );
}

export function listCodeProjects(
  ctx: WakeContext,
  isLive: (projectId: string) => boolean = hasLease
): CodeProjects {
  if (!ctx.companionAccess?.allowCodeChats()) return { enabled: false, projects: [] };
  const projects = [...storedCodeProjects(ctx.configDir).values()].map(({ projectId, name }) => ({
    projectId,
    name,
    live: isLive(projectId)
  }));
  return { enabled: true, projects };
}

/** Queue a start of the project's code runtime for the Mac app unless it is already up. */
export function wakeCodeProject(
  ctx: WakeContext,
  projectId: string,
  isLive: (projectId: string) => boolean = hasLease
): WakeResult {
  const access = ctx.companionAccess;
  if (!access?.allowCodeChats()) return { status: "disabled" };
  const project = storedCodeProjects(ctx.configDir).get(projectId);
  if (!project) return { status: "unknown" };
  if (isLive(projectId)) return { status: "live" };
  access.runtimeWake.enqueue({ projectId, workspace: project.workspace, mode: "code" });
  return { status: "waking" };
}
