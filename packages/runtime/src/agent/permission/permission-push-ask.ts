/**
 * The question a git push owes the user, and the one standing answer to it: a
 * chat that looks after a pull request may be allowed to push to that pull
 * request's own branch. Any other branch or remote is asked every time.
 */

import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import { pushRule } from "../../permissions/session-shell-rules.js";
import { currentBranchSync, DEFAULT_REMOTE, pushTargetOf } from "../../tools/git/git-pr-branch.js";
import { resolveGitCall } from "../../tools/tool-selectors.js";
import { currentToolWorkspace } from "../../tools/tool-workspace-scope.js";
import type { PermissionRememberRule, PullRequestPush } from "./permission-ask-types.js";

/** Where a `git` push call goes; undefined for any other call. */
function pushTarget(
  toolName: string,
  args: Record<string, unknown>,
  workspaceRoot: string | undefined
): { branch: string; remote: string } | undefined {
  if (resolveGitCall(toolName, args)?.domain !== "push") return undefined;
  const text = (key: string) => (typeof args[key] === "string" ? args[key].trim() : "");
  const asked = { branch: text("branch"), remote: text("remote") };
  const root = currentToolWorkspace()?.root ?? workspaceRoot;
  if (!root) return { branch: asked.branch || "HEAD", remote: asked.remote || DEFAULT_REMOTE };
  const { local, remote, branch } = pushTargetOf(root, asked, currentBranchSync(root));
  return { branch: branch ?? local, remote };
}

function goesToPullRequest(
  target: { branch: string; remote: string },
  push: PullRequestPush | undefined
): push is PullRequestPush {
  return push?.branch === target.branch && target.remote === DEFAULT_REMOTE;
}

/** The user already allowed this chat to push there. */
export function pushIsAllowed(
  toolName: string,
  args: Record<string, unknown>,
  workspaceRoot: string | undefined,
  push: PullRequestPush | undefined
): boolean {
  if (!push?.granted) return false;
  const target = pushTarget(toolName, args, workspaceRoot);
  return target !== undefined && goesToPullRequest(target, push);
}

/** The question of a push and the lasting answer it may offer; undefined when none is owed. */
export function pushQuestion(
  toolName: string,
  args: Record<string, unknown>,
  workspaceRoot: string | undefined,
  push: PullRequestPush | undefined
): { phrase: DisplayPhrase; chatRule?: PermissionRememberRule } | undefined {
  const target = pushTarget(toolName, args, workspaceRoot);
  if (!target) return undefined;
  const ours = goesToPullRequest(target, push);
  if (ours && push.granted) return undefined;
  return {
    phrase: phrase("ask.permission.publish_git_push", { tool: toolName, ...target }),
    ...(ours ? { chatRule: pushRule(push.branch, push.number) } : {})
  };
}
