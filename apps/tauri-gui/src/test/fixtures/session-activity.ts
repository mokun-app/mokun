import type { ActivityStatus, SessionActivityView } from "../../application/session-activity.js";

/**
 * One activity row as the runtime ships it: the flags a test sets, plus the
 * `status` word the runtime would derive from them (asks, then running, then a
 * failed phase). A test that pins `status` itself passes it in `over`.
 */
export function activityFixture(over: Partial<SessionActivityView> = {}): SessionActivityView {
  const flags = {
    generating: false,
    phase: "idle",
    pendingPermission: false,
    pendingUserInput: false,
    error: null,
    ...over
  };
  const status: ActivityStatus = flags.pendingPermission
    ? "waiting_permission"
    : flags.pendingUserInput
      ? "waiting_input"
      : flags.generating
        ? "running"
        : flags.phase === "failed"
          ? "failed"
          : "idle";
  return { status, ...flags };
}

/** The same row as a runtime wire object (`error` omitted when empty). */
export function activityWire(over: Partial<SessionActivityView> = {}): Record<string, unknown> {
  const { error, ...row } = activityFixture(over);
  return error === null ? row : { ...row, error };
}
