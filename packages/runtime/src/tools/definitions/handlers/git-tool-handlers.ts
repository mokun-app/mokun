import { gitCommit } from "../../git/git-commit.js";
import { gitPrReview } from "../../git/git-pr-review.js";
import { gitStatus, gitDiff, gitLog, gitPush } from "../../git/git-tools.js";
import { hostGitApprovalRefusal, runBehindGitControl } from "../../../workspace/host-git.js";
import {
  GIT_ACTIONS,
  GIT_OPERATIONS,
  leavesSandbox,
  resolveGitCall
} from "../../tool-selectors.js";

/** Dispatch the `git` frontdoor. Returns null when `name` is not handled here. */
export async function handleGitTool(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>
): Promise<string | null> {
  if (name !== "git") return null;
  const call = resolveGitCall("git", args);
  if (!call) {
    return JSON.stringify({
      success: false,
      error: `git requires action ${GIT_ACTIONS.join("|")}`
    });
  }
  const operations = GIT_OPERATIONS[call.domain];
  if (operations && !operations.includes(call.operation)) {
    return JSON.stringify({
      success: false,
      error: `git action=${call.domain} requires operation ${operations.join("|")}`
    });
  }
  // Commit, push and PR create leave the OS sandbox: only after the permission plane approved.
  const unapproved = leavesSandbox(call) ? hostGitApprovalRefusal(call.domain) : null;
  if (unapproved !== null) return unapproved;
  const forwarded = { ...args };
  delete forwarded.action;
  delete forwarded.operation;
  if (call.operation) forwarded.action = call.operation;
  // Git runs hooks, filters and config commands outside the shell's sandbox
  // fence; what the agent wrote into them needs the user's approval first.
  return runBehindGitControl(
    workspaceRoot,
    async () => {
      switch (call.domain) {
        case "status":
          return gitStatus(workspaceRoot);
        case "diff":
          return gitDiff(workspaceRoot, forwarded);
        case "log":
          return gitLog(workspaceRoot, forwarded);
        case "commit":
          return gitCommit(workspaceRoot, forwarded);
        case "push":
          return gitPush(workspaceRoot, forwarded);
        default:
          return gitPrReview(workspaceRoot, forwarded);
      }
    },
    (refusal) => refusal
  );
}
