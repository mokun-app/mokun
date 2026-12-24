import { describe, expect, it } from "vitest";
import {
  formatPermissionRejection,
  normalizePermissionResolution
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
});
