export type ApprovalMode = "ask" | "accept-edits" | "full-auto" | "plan";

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

export type ShellSafetyLevel = "none" | "destructive" | "secret_exposure" | "secret_write";

/**
 * What a server says about a tool, when it says anything: `reads` (it only
 * reads) or `destructive` (it deletes or overwrites). A label to show next to
 * the tool; the dialog default reads the live bridge's declaration instead
 * (`lookupMcpToolRisk`).
 */
export type McpToolHint = "reads" | "destructive";
