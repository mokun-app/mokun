/**
 * Where a resolved window came from. `assumed` means nothing reported it — the
 * server did not answer (or not with a window) and no catalog row knows the
 * model — so the number is a conservative guess the user should confirm.
 * Clients mark the context meter for it; this is the only owner of the call.
 */
export type ContextWindowSource = "discovered" | "profile" | "manual" | "assumed";

/** Thinking level id — legacy fast/auto/deep plus provider-declared levels. */
export type ChatThinkingMode = string;
