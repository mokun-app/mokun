import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  IPC_ACTION_DEADLINE_MS,
  IPC_CONTROL_ACTION_DEADLINE_MS,
  IPC_CONTROL_LANE_METHODS,
  IpcActionAbortedError,
  resolveIpcActionDeadlineMs,
  throwIfIpcActionAborted
} from "./ipc-action-deadline.js";
import { IPC_GENERATION_METHODS, IPC_INTERACTION_METHODS } from "./protocol.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

describe("IPC control lane", () => {
  it("matches the contract file the Mac and iOS clients assert against", () => {
    const contract = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "contracts/ipc-control-lane-methods.json"), "utf8")
    ) as { methods: string[] };
    expect([...IPC_CONTROL_LANE_METHODS].sort()).toEqual([...contract.methods].sort());
  });

  it("names only real generation / interaction methods", () => {
    for (const method of IPC_CONTROL_LANE_METHODS) {
      expect(
        IPC_GENERATION_METHODS.has(method as never) || IPC_INTERACTION_METHODS.has(method as never)
      ).toBe(true);
    }
  });

  it("holds control actions to a short deadline, everything else under the clients' 120 s", () => {
    expect(resolveIpcActionDeadlineMs("cancel")).toBe(IPC_CONTROL_ACTION_DEADLINE_MS);
    expect(resolveIpcActionDeadlineMs("sendMessage")).toBe(IPC_ACTION_DEADLINE_MS);
    expect(IPC_ACTION_DEADLINE_MS).toBeLessThan(120_000);
  });
});

describe("throwIfIpcActionAborted", () => {
  it("passes while the caller waits and throws the abort cause once it gave up", () => {
    const controller = new AbortController();
    expect(() => throwIfIpcActionAborted(controller.signal, "sendMessage")).not.toThrow();
    controller.abort(new IpcActionAbortedError("sendMessage", "deadline"));
    expect(() => throwIfIpcActionAborted(controller.signal, "sendMessage")).toThrow(
      /outcome unknown/
    );
    expect(() => throwIfIpcActionAborted(undefined, "sendMessage")).not.toThrow();
  });
});
