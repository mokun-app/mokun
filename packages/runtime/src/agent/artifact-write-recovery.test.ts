import { describe, expect, it } from "vitest";
import { buildArtifactWriteRecoveryMode } from "./artifact-write-recovery.js";
import { buildRecoveryModeMessageResolved } from "./orchestrator/recovery/recovery-mode.js";

const buildArtifactWriteRecoveryMessage = (
  options?: Parameters<typeof buildArtifactWriteRecoveryMode>[0]
): string => buildRecoveryModeMessageResolved(buildArtifactWriteRecoveryMode(options));

describe("artifact-write-recovery", () => {
  it("returns chunked workspace guidance via RecoveryMode", () => {
    const msg = buildArtifactWriteRecoveryMessage();
    expect(msg).toMatch(/\[RECOVERY MODE: write_recovery\]/);
    expect(msg).toContain("workspace_create");
    expect(msg).toContain("workspace_append");
    expect(msg).not.toMatch(/\[SYSTEM:/);
  });

  it("uses skill-owned output guidance when requested", () => {
    const msg = buildArtifactWriteRecoveryMessage({
      skillOwnsOutput: true,
      workspaceRoot: "/chat/ws"
    });
    expect(msg).toContain("skill_output");
    expect(msg).toMatch(/\[RECOVERY MODE: write_recovery\]/);
    expect(buildArtifactWriteRecoveryMessage()).toContain("workspace_create");
  });
});
