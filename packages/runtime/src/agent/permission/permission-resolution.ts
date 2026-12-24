import { SHELL_TASK_ACTION_HANDLERS } from "../../tools/shell/shell-task-actions.js";

/** Structured outcome from a permission prompt (GUI or IPC). */
/** What every refusal the user or the mode issued ends with, so a denial is never a dead end. */
export const REFUSED_NEXT_STEP =
  "Do not repeat this call: continue another way, or ask the user what to do instead.";

export type PermissionRejectCode =
  | "user_denied"
  | "superseded"
  | "cancelled"
  | "workspace_file_access"
  | "needs_user_approval"
  | "needs_user_confirmation"
  | "malformed_shell_call";

export type PermissionResolution =
  | {
      allowed: true;
      /**
       * "…and remember this for that folder."
       *
       * The back-channel the path-boundary plane needs to be an ASK rather than
       * a deny (threat model: leaving the workspace is allowed *with
       * a question*, and the question must be answerable once). `PolicyRule`
       * already understood `pathPrefix`; what was missing was any way for the
       * dialog to say so — the resolution type had no field for it, so the whole
       * rule shape was unreachable.
       *
       * The host persists it and seeds `PermissionPolicyEngine` with an `allow`
       * rule; the runtime itself stays stateless here.
       */
      rememberPathPrefix?: string;
      /**
       * "…and allow this from now on": the settings allow rule the prompt
       * offered (`PermissionAskPrompt.rememberRule`, e.g. a browser host). The
       * host writes it to the user's settings, where Settings lists it.
       */
      rememberRule?: string;
    }
  | { allowed: false; code: PermissionRejectCode };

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
      return `[permission denied by user] ${REFUSED_NEXT_STEP}`;
  }
}
