import { describe, expect, it } from "vitest";

import { projectConnection } from "./connection-projection.js";

const info = {
  connectionId: "c",
  runtimeInstanceId: "rt",
  buildHash: "b",
  protocolVersion: 1,
  ownership: "attached" as const
};

describe("projectConnection", () => {
  it("says a joined runtime only while connected to it", () => {
    expect(projectConnection({ state: "ready", info }).runtimeAttached).toBe(true);
    expect(
      projectConnection({ state: "ready", info: { ...info, ownership: "owned" } }).runtimeAttached
    ).toBe(false);
    expect(projectConnection({ state: "stopped" }).runtimeAttached).toBe(false);
  });

  it("carries the failure code of a failed connect", () => {
    expect(
      projectConnection({ state: "failed", message: "runtime_unreachable: gone" })
    ).toMatchObject({ connection: "failed", connectionFailure: "unreachable" });
    expect(projectConnection({ state: "failed", message: "spawn" }).connectionFailure).toBeNull();
  });
});
