/**
 * When a commit of the agent is put to the user. A commit writes the user's
 * history in their name, so Ask and Accept edits ask before it, with a yes for
 * the rest of the chat on offer. `/commit` and the care for a pull request are
 * orders to commit, a run with nobody there has no one to ask, and Full auto
 * answers it like any other call.
 */

import { DEFAULT_APPROVAL_MODE } from "../../permissions/approval-mode.js";
import { sessionGitRule } from "../../permissions/session-shell-rules.js";
import type { SessionShellGrants } from "../../permissions/session-shell-grants.js";
import { commitsInProject } from "../../tools/shell/shell-commit-lines.js";
import type {
  PermissionAskHostContext,
  PermissionAskPreflightInput,
  PermissionRememberRule
} from "./permission-ask-types.js";

const COMMIT_RULE = sessionGitRule("commit");

/** The host's facts with the orders of this chat that include committing. */
export function withCommitConsent(
  context: PermissionAskHostContext | undefined,
  grants: Pick<SessionShellGrants, "commitOrdered">
): PermissionAskHostContext | undefined {
  if (!context || context.commitsAllowed) return context;
  return grants.commitOrdered || context.pullRequestPush
    ? { ...context, commitsAllowed: true }
    : context;
}

/** A shell line that commits in the project and that no standing consent of the user covers. */
export function shellCommitOwesQuestion(
  input: PermissionAskPreflightInput,
  command: string,
  startDirectory: string
): boolean {
  return (
    input.commitsAllowed !== true &&
    (input.approvalMode ?? DEFAULT_APPROVAL_MODE) !== "full-auto" &&
    !input.sessionGitGrants?.includes("commit") &&
    commitsInProject(command, input.workspaceRoot, startDirectory)
  );
}

/** The chat's answer for such a line: the same one the `git` tool's commit offers. */
export function shellCommitRememberRule(
  input: PermissionAskPreflightInput,
  command: string,
  startDirectory: string
): PermissionRememberRule | undefined {
  return shellCommitOwesQuestion(input, command, startDirectory) ? COMMIT_RULE : undefined;
}
