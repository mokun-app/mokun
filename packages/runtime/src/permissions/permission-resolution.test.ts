import { describe, expect, it } from "vitest";
import {
  formatPermissionRejection,
  isDeniedByUser,
  normalizePermissionResolution,
  REFUSED_NEXT_STEP
} from "./permission-resolution.js";

describe("permission-resolution", () => {
  it("normalizes boolean resolutions", () => {
    expect(normalizePermissionResolution(true)).toEqual({ allowed: true });
    expect(normalizePermissionResolution(false)).toEqual({
      allowed: false,
      code: "user_denied"
    });
  });

  it("formats a malformed shell call with its own steer, not the secret-write lecture", () => {
    const message = formatPermissionRejection("malformed_shell_call");
    expect(message).toMatch(/malformed shell call/i);
    expect(message).toMatch(/executable command/i);
    expect(message).not.toMatch(/API key/i);
    // Only actions the shell_task schema has; `execute` is a shell_exec concern.
    expect(message).toContain("(read, wait, stdin, kill, list)");
    expect(message).not.toContain("execute");
  });

  it("formats the workspace file access steer", () => {
    const message = formatPermissionRejection("workspace_file_access");
    expect(message).toMatch(/workspace_read/);
    // The ask is per call: never promise a standing allow the gate does not honor.
    expect(message).not.toMatch(/always/i);
    expect(message).toMatch(/asked again/);
  });

  it("says a forced ask needs the user and that this run cannot ask", () => {
    const message = formatPermissionRejection("needs_user_approval");
    expect(message).toMatch(/needs the user's approval/);
    expect(message).toMatch(/this run cannot ask/);
    expect(message).not.toMatch(/cancelled/);
  });

  it("passes a structured resolution through untouched, with what it asks to remember", () => {
    const resolution = { allowed: true as const, rememberPathPrefix: "/data/out" };
    expect(normalizePermissionResolution(resolution)).toBe(resolution);
    const refusal = { allowed: false as const, code: "superseded" as const };
    expect(normalizePermissionResolution(refusal)).toBe(refusal);
  });

  it("invites a retry only for a request a newer one cancelled", () => {
    const superseded = formatPermissionRejection("superseded");
    expect(superseded).toContain("[permission denied: superseded]");
    expect(superseded).toMatch(/Retry the command if still needed/);
    expect(formatPermissionRejection("cancelled")).toBe("[permission denied: run cancelled]");
  });

  it("tells an unattended run that the unconfirmed command did not run", () => {
    const message = formatPermissionRejection("needs_user_confirmation");
    expect(message).toMatch(/It was not run/);
    expect(message).toMatch(/nobody can/);
    expect(message).not.toMatch(/Retry/);
  });

  it("tells the model not to repeat a call the user refused", () => {
    const rejection = formatPermissionRejection("user_denied");
    expect(isDeniedByUser(rejection)).toBe(true);
    expect(rejection).toContain("The user was asked about this call and said no");
    expect(rejection.endsWith(REFUSED_NEXT_STEP)).toBe(true);
    expect(REFUSED_NEXT_STEP).toMatch(/^Do not repeat this call/);
  });
});
