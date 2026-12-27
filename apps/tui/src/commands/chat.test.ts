import { describe, expect, it } from "vitest";

import { testHost } from "../test-support/host.js";
import { chatCommands, offeredTurns } from "./chat.js";

const row = (order: number, role: string, actions: string[], extra: object = {}) => ({
  id: `m${order}`,
  order,
  role,
  text: `${role} ${order}`,
  createdAt: 0,
  ...(actions.length ? { actions } : {}),
  ...extra
});
const messages = [
  row(1, "user", ["edit", "fork", "rewind"], { checkpointRunId: "run-1" }),
  row(2, "assistant", ["fork"]),
  row(3, "user", ["edit"]),
  row(4, "assistant", [])
];
const view = (generating: boolean) => ({
  stream: { messages, scalars: { generating } }
});
const command = (name: string) => chatCommands.find((entry) => entry.name === name)!;

describe("message actions", () => {
  it("offers exactly the rows the runtime marks, with the user message each call names", () => {
    const { app } = testHost({}, view(false));
    const ids = (kind: "edit" | "fork" | "rewind") =>
      offeredTurns(app, kind).map((turn) => [turn.message.id, turn.userId]);
    expect(ids("edit")).toEqual([
      ["m3", "m3"],
      ["m1", "m1"]
    ]);
    expect(ids("fork")).toEqual([
      ["m2", "m1"],
      ["m1", "m1"]
    ]);
  });

  it("offers none while a run works", () => {
    expect(offeredTurns(testHost({}, view(true)).app, "edit")).toEqual([]);
  });

  it("forks once per point, labelled with the question", async () => {
    const host = testHost({}, view(false));
    await command("fork").run(host.app, "");
    expect(host.top().options.items.map((item) => item.label)).toEqual(["user 1"]);
    await host.pick("user 1");
    expect(host.calls).toEqual([["forkSession", { userMessageId: "m1" }]]);
  });
});
