// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellSecurityLevel } from "../domain/shell-security.js";
import { useShellSecurityPort, type ShellRuntimeCommands } from "./shell-security-ports.js";

function portAt(level: ShellSecurityLevel, projectId?: string) {
  const executeRaw = vi.fn(async (method: string, _params?: unknown, _options?: unknown) => ({
    kind: "ok" as const,
    id: "r",
    result:
      method === "addAllowedCommands" ? { success: false, reason: "too broad" } : { grants: [] }
  }));
  const chatStore = { executeRaw, command: vi.fn() } as unknown as ChatStore;
  const commands = {} as ShellRuntimeCommands;
  const { result } = renderHook(() =>
    useShellSecurityPort({ chatStore, commands, level, projectId })
  );
  return { port: result.current, executeRaw };
}

describe("useShellSecurityPort", () => {
  it("reads the app's own list and settings on the app's page", async () => {
    const { port, executeRaw } = portAt("app");
    await port.grants.load();
    await port.settings.load();
    expect(executeRaw).toHaveBeenCalledWith("listStandingGrants", { scope: "global" }, undefined);
    expect(executeRaw).toHaveBeenCalledWith("getSettings", { scope: "global" }, undefined);
  });

  it("names the chat project for its grants while the settings stay the app's", async () => {
    const { port, executeRaw } = portAt("chat", "p1");
    await port.grants.load();
    await port.settings.load();
    expect(executeRaw).toHaveBeenCalledWith(
      "listStandingGrants",
      { scope: "project" },
      { projectId: "p1" }
    );
    expect(executeRaw).toHaveBeenCalledWith("getSettings", { scope: "global" }, undefined);
  });

  it("addresses the open code project without naming it, and passes a refusal on", async () => {
    const { port, executeRaw } = portAt("code");
    await expect(port.grants.allowCommands(["npm"])).rejects.toThrow("too broad");
    expect(executeRaw).toHaveBeenCalledWith(
      "addAllowedCommands",
      { prefixes: ["npm"], scope: "project" },
      undefined
    );
  });
});
