import { describe, expect, it, vi } from "vitest";

import type { PermissionAskPrompt } from "@mokun/runtime";

import { headlessPermissionWiring } from "./headless-permission.js";

// The ledger is read through the runtime export; what is under test is that the
// headless wiring asks for the run's own session id and hands the answer to
// both the middleware's host facts and the ask verdict.
const ownedResources = vi.hoisted(() =>
  vi.fn((sessionId: string) =>
    sessionId === "headless-run-1"
      ? [{ engine: "docker" as const, kind: "container" as const, name: "fixture-db-1" }]
      : []
  )
);
vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  ownedResourcesOfSession: ownedResources
}));

const removal = (name: string) => ({
  id: "call-rm",
  type: "function" as const,
  function: {
    name: "shell_exec",
    arguments: JSON.stringify({ command: `docker rm -f ${name}` })
  }
});

describe("headless permission wiring", () => {
  const wiring = (sessionId: string) =>
    headlessPermissionWiring({
      workspaceRoot: "/tmp/mokun-headless-ws",
      sessionId,
      dangerouslySkipSandbox: true
    });

  it("carries the run's own ledger in the host facts", () => {
    expect(wiring("headless-run-1").getPermissionAskContext().ownedResources).toEqual([
      { engine: "docker", kind: "container", name: "fixture-db-1" }
    ]);
    expect(wiring("headless-run-2").getPermissionAskContext().ownedResources).toEqual([]);
  });

  it("answers a removal of the run's own container and refuses any other", async () => {
    const { permissionController } = wiring("headless-run-1");
    // The headless verdict reads the call itself; the plane's prompt only feeds a dialog.
    const prompt = { toolName: "shell_exec", displayReason: "" } as PermissionAskPrompt;
    const ask = (name: string) =>
      permissionController.ask(removal(name), "", undefined, { prompt });
    expect(await ask("fixture-db-1")).toBe(true);
    expect(await ask("fixture-db-2")).toMatchObject({ allowed: false });
  });
});
