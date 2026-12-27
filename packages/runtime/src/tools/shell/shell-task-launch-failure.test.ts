import { describe, expect, it } from "vitest";
import { fileBackedLaunchFailure } from "./shell-task-launch.js";

describe("fileBackedLaunchFailure", () => {
  it("names only its own failure when no pipe launch came before", () => {
    expect(fileBackedLaunchFailure(undefined, new Error("sandbox not ready"))).toBe(
      "shell spawn failed (sandbox not ready)"
    );
  });

  it("names both failures after a pipe launch that failed", () => {
    expect(fileBackedLaunchFailure(new Error("EBADF"), new Error("sandbox not ready"))).toBe(
      "shell spawn failed (EBADF); file-backed fallback also failed (sandbox not ready)"
    );
  });
});
