import { describe, expect, it } from "vitest";
import { platformCopy, resolveClientCapabilities } from "./capabilities.js";

describe("resolveClientCapabilities", () => {
  it("keeps desktop surfaces enabled on linux and windows", () => {
    for (const platform of ["linux", "windows"] as const) {
      const caps = resolveClientCapabilities(platform);
      expect(caps.chatStreaming.available).toBe(true);
      expect(caps.workspaceEditor.available).toBe(true);
      expect(caps.fileDialogs.available).toBe(true);
      expect(caps.sidecarRuntime.available).toBe(true);
    }
  });

  it("offers dictation and read-aloud on every platform: the runtime's models do the work", () => {
    for (const platform of ["linux", "windows", "macos"] as const) {
      expect(resolveClientCapabilities(platform).dictation.available).toBe(true);
      expect(resolveClientCapabilities(platform).readAloud.available).toBe(true);
    }
  });

  it("lets the ground through only where the shell measured a window backdrop", () => {
    expect(resolveClientCapabilities("windows").translucentGround).toBe(false);
    expect(
      resolveClientCapabilities("windows", { translucentGround: true }).translucentGround
    ).toBe(true);
  });

  it("carries native homeDir for path abbreviation", () => {
    expect(resolveClientCapabilities("macos").homeDir).toBe("");
    expect(resolveClientCapabilities("macos", { homeDir: "/Users/dev" }).homeDir).toBe(
      "/Users/dev"
    );
  });

  it("owns the platform file-manager reveal label and device noun", () => {
    expect(resolveClientCapabilities("macos").revealInFileManagerLabel).toBe("Reveal in Finder");
    expect(resolveClientCapabilities("windows").revealInFileManagerLabel).toBe("Show in Explorer");
    expect(resolveClientCapabilities("linux").revealInFileManagerLabel).toBe("Show in Files");
    expect(platformCopy("linux")).toEqual({
      revealInFileManager: "Show in Files",
      thisDevice: "this computer",
      myDevice: "my computer"
    });
  });

  it("offers system notifications only inside the native shell", () => {
    expect(resolveClientCapabilities("linux").systemNotifications).toEqual({
      available: false,
      reason: "native-shell-only"
    });
    expect(
      resolveClientCapabilities("windows", { nativeShell: true }).systemNotifications.available
    ).toBe(true);
  });
});
