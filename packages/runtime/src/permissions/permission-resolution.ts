import { SHELL_TASK_ACTION_HANDLERS } from "../tools/shell/shell-task-actions.js";
import type { PermissionRejectCode, PermissionResolution } from "../contracts/permission-types.js";

/** Structured outcome from a permission prompt (GUI or IPC). */
/** What every refusal the user or the mode issued ends with, so a denial is never a dead end. */
export const REFUSED_NEXT_STEP =
  "Do not repeat this call: continue another way, or ask the user what to do instead.";

/** What a refusal by a rule ends with: the rule names one spelling and means what the command does. */
export const RULE_REFUSED_NEXT_STEP =
  "This is about what the call does, not about its wording: do not reach the same result with " +
  "another command or tool. Do the rest of the task, or say what stands in the way and ask the user.";

const DENIED_BY_USER = "[permission denied by user]";

/** The result of a call the user said no to; `next` tells the model what follows from it. */
export const deniedByUser = (next: string): string =>
  `${DENIED_BY_USER} The user was asked about this call and said no, so it did not run. ${next}`;

/** Whether a call did not run because the user said no: a decision, not a failure of the call. */
export const isDeniedByUser = (result: string): boolean => result.startsWith(DENIED_BY_USER);

export function normalizePermissionResolution(
  value: boolean | PermissionResolution
): PermissionResolution {
  if (typeof value === "boolean") {
    return value ? { allowed: true } : { allowed: false, code: "user_denied" };
  }
  return value;
}

export function formatPermissionRejection(code: PermissionRejectCode): string {
  switch (code) {
    case "superseded":
      return (
        "[permission denied: superseded] A newer tool needed approval first; " +
        "the prior request was auto-cancelled. Retry the command if still needed."
      );
    case "cancelled":
      return "[permission denied: run cancelled]";
    case "workspace_file_access":
      return (
        "[permission denied: workspace file access] Reading or searching workspace files " +
        "through the shell needs approval for each call. Read files with `workspace_read` " +
        "and search content with `workspace_search`; when the shell form is genuinely " +
        "needed, retry it and the user is asked again."
      );
    case "needs_user_approval":
      return (
        "[permission denied: needs the user's approval] This call needs the user's approval " +
        "and this run cannot ask. Choose a way that stays on this machine and inside the " +
        "workspace, or say in the final answer what the user has to approve."
      );
    case "needs_user_confirmation":
      return (
        "[permission denied: needs the user's confirmation] This command is one the user must " +
        "confirm, and this run is unattended, so nobody can. It was not run: continue without it."
      );
    case "malformed_shell_call":
      return (
        "[permission denied: malformed shell call] This shell call carries no executable " +
        "command. Pass `command` for shell_exec/shell_start, or a known shell_task action " +
        `(${Object.keys(SHELL_TASK_ACTION_HANDLERS).join(", ")}).`
      );
    default:
      return deniedByUser(REFUSED_NEXT_STEP);
  }
}

export type { PermissionRejectCode, PermissionResolution };
