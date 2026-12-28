import { afterEach, describe, expect, it, vi } from "vitest";

const applied = vi.hoisted(() => [] as Array<{ shellOsSandboxMode?: string }>);
const protectedUrls = vi.hoisted(() => [] as string[]);
vi.mock("@mokun/runtime", () => ({
  applyShellSandboxSettings: (settings: { shellOsSandboxMode?: string }) => {
    applied.push(settings);
  },
  projectSettingsFor: (ctx: { settings: object; projectOwn?: object }) => ({
    ...ctx.settings,
    ...ctx.projectOwn
  }),
  configuredModelEndpointUrls: (settings: { configuredEndpoints?: string[] }) =>
    settings.configuredEndpoints ?? [],
  protectSandboxLoopbackUrl: (url: string) => {
    protectedUrls.push(url);
  }
}));

import {
  applyEffectiveShellSandbox,
  effectiveShellAutoApprove,
  effectiveShellSandboxSettings
} from "./shell-sandbox-wiring.js";

describe("effective shell sandbox", () => {
  afterEach(() => {
    applied.length = 0;
    protectedUrls.length = 0;
  });

  it("keeps a headless --dangerously-skip-sandbox across every re-apply", () => {
    const ctx = {
      settings: { shellOsSandboxMode: "prefer" as const },
      headlessRun: { dangerouslySkipSandbox: true }
    };
    // Boot, then the per-tool-call / per-ask re-applies the wiring performs.
    for (let call = 0; call < 3; call += 1) applyEffectiveShellSandbox(ctx as never);
    expect(applied.map((settings) => settings.shellOsSandboxMode)).toEqual(["off", "off", "off"]);
    // Never written into the settings (the GUI's persisted choice).
    expect(ctx.settings.shellOsSandboxMode).toBe("prefer");
  });

  it("follows the settings when no run-level override exists", () => {
    applyEffectiveShellSandbox({ settings: { shellOsSandboxMode: "require" } } as never);
    expect(applied[0]?.shellOsSandboxMode).toBe("require");
    expect(
      effectiveShellSandboxSettings(
        { shellOsSandboxMode: "prefer" },
        { dangerouslySkipSandbox: false }
      ).shellOsSandboxMode
    ).toBe("prefer");
  });

  it("takes the code project's own choice, and the app's in a chat runtime", () => {
    const ctx = {
      settings: { shellOsSandboxMode: "prefer" },
      projectOwn: { shellOsSandboxMode: "require" },
      workspaceRoot: "/work/station"
    };
    applyEffectiveShellSandbox({ ...ctx, isChatMode: false } as never);
    applyEffectiveShellSandbox({ ...ctx, isChatMode: true } as never);
    expect(applied.map((settings) => settings.shellOsSandboxMode)).toEqual(["require", "prefer"]);
  });

  it("limits GUI shellAutoApprove to sandboxed commands in a headless run", () => {
    const gui = { settings: { shellAutoApprove: true } };
    const headless = { ...gui, headlessRun: { dangerouslySkipSandbox: false } };
    expect(effectiveShellAutoApprove(gui, false)).toBe(true);
    expect(effectiveShellAutoApprove(headless, false)).toBe(false);
    expect(effectiveShellAutoApprove(headless, true)).toBe(true);
    expect(effectiveShellAutoApprove({ settings: { shellAutoApprove: false } }, true)).toBe(false);
  });

  it("protects the session endpoint and every configured model endpoint, nothing else", () => {
    applyEffectiveShellSandbox(
      {
        settings: {
          shellOsSandboxMode: "prefer",
          configuredEndpoints: ["http://localhost:11434/v1", "http://127.0.0.1:8081/v1"]
        }
      } as never,
      "http://localhost:1235/v1"
    );
    expect(protectedUrls).toEqual([
      "http://localhost:1235/v1",
      "http://localhost:11434/v1",
      "http://127.0.0.1:8081/v1"
    ]);
  });
});
