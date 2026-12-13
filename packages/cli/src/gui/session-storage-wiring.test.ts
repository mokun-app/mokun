import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultSettings, getSessionsDir } from "@mokun/runtime";
import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { calls, parseSource } from "../../../../scripts/release/source-ast.mjs";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { setupSessionStorage } from "./session-storage-wiring.js";

const GUI_SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../gui-server.ts");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("setupSessionStorage", () => {
  it("uses the configured session path when auto-save points there", async () => {
    vi.stubEnv("HOME", await makeTempDir("mokun-session-storage-home-"));
    const sessionPath = await makeTempDir("mokun-session-storage-custom-");
    const ctx = {
      configDir: await makeTempDir("mokun-session-storage-config-"),
      settings: { ...defaultSettings, sessionAutoSave: true, sessionPath }
    } as GuiRuntimeContext;
    setupSessionStorage(ctx);
    expect(ctx.sessionsDir).toBe(sessionPath);
  });

  it("falls back to the default sessions dir without a configured path", async () => {
    vi.stubEnv("HOME", await makeTempDir("mokun-session-storage-home-"));
    const ctx = {
      configDir: await makeTempDir("mokun-session-storage-config-"),
      settings: { ...defaultSettings, sessionAutoSave: false, sessionPath: "/ignored" }
    } as GuiRuntimeContext;
    setupSessionStorage(ctx);
    expect(ctx.sessionsDir).toBe(getSessionsDir());
  });
});

// Boot order: every session scope's AgentController gets `ctx.sessionsDir`
// (the usage ledger persists beside the session) and the IPC deps capture it
// too, so it is resolved from the loaded settings before any of them runs.
describe("runGuiServer boot order", () => {
  const gui = parseSource(readFileSync(GUI_SERVER, "utf8"), GUI_SERVER);
  const callStart = (name: string): number => {
    const [first] = calls(gui, name);
    expect(first, `${name}(…) is not called in gui-server.ts`).toBeDefined();
    return first!.node.getStart(gui);
  };

  it("resolves sessionsDir after settings load and before any consumer wires it", () => {
    const storage = callStart("setupSessionStorage");
    expect(callStart("bootstrapProviderAndSettings")).toBeLessThan(storage);
    for (const consumer of [
      "wireSharedAgentServices",
      "setupSessionLifecycle",
      "openBootSession",
      "buildIpcServerDeps",
      "setupCrossProcessSessionWatch"
    ]) {
      expect(storage, consumer).toBeLessThan(callStart(consumer));
    }
  });
});
