/**
 * The question a git push owes the user, and the one standing answer to it: a
 * chat that looks after a pull request may be allowed to push to that pull
 * request's own branch. Any other branch or remote is asked every time.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import { pushRule } from "../../permissions/session-shell-rules.js";
import { resolveGitCall } from "../../tools/tool-selectors.js";
import { currentToolWorkspace } from "../../tools/tool-workspace-scope.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { PermissionRememberRule, PullRequestPush } from "./permission-ask-types.js";

const DEFAULT_REMOTE = "origin";

/** Branch HEAD points at, read from `.git/HEAD`; "HEAD" when detached or unreadable. */
function currentBranchLabel(root: string | undefined): string {
  if (!root) return "HEAD";
  try {
    const head = readFileSync(path.join(root, ".git", "HEAD"), "utf8").trim();
    return head.startsWith("ref: refs/heads/") ? head.slice("ref: refs/heads/".length) : "HEAD";
  } catch (error) {
    noteSuppressedError("permission-push-ask.current-branch", error, "probe");
    return "HEAD";
  }
}

/** Where a `git` push call goes; undefined for any other call. */
function pushTarget(
  toolName: string,
  args: Record<string, unknown>,
  workspaceRoot: string | undefined
): { branch: string; remote: string } | undefined {
  if (resolveGitCall(toolName, args)?.domain !== "push") return undefined;
  const text = (key: string) => (typeof args[key] === "string" ? args[key].trim() : "");
  return {
    branch: text("branch") || currentBranchLabel(currentToolWorkspace()?.root ?? workspaceRoot),
    remote: text("remote") || DEFAULT_REMOTE
  };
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
