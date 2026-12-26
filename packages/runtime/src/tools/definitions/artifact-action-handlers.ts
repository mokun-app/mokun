// ── artifact ──────────────────────────────────────────────────────────────

/** Canonical `artifact` actions and the handlers that implement them (chat keeps those names behind the frontdoor). */
export const ARTIFACT_ACTION_HANDLERS: Readonly<Record<string, string>> = {
  create: "create_artifact",
  read: "read_artifact",
  list: "list_artifacts",
  update: "update_artifact",
  patch: "patch_artifact",
  validate: "validate_artifact"
};
