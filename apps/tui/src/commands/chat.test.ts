import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import { send, newSession } from "../session.js";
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

const changed = (paths: string[]) => ({
  turnPresentation: {
    turnId: "t1",
    startedAt: 0,
    steps: [],
    filesChanged: {
      files: paths.map((path) => ({ path, displayName: path, additions: 1, deletions: 0 })),
      totalAdditions: paths.length,
      totalDeletions: 0
    }
  }
});

/** A prompt that only holds its text. */
function prompt() {
  let text = "";
  return {
    getExpandedText: () => text,
    setText: (next: string) => void (text = next),
    insertTextAtCursor: () => {},
    render: () => [],
    invalidate: () => {}
  };
}

describe("/rewind", () => {
  const turns = [
    row(1, "user", ["rewind"], { checkpointRunId: "run-1", text: "Add\tthe tide table" }),
    row(2, "assistant", [], changed(["tides.ts", "quay.ts"])),
    row(3, "user", []),
    row(4, "assistant", [], changed(["quay.ts"]))
  ];

  it("names what goes, then gives the message's text back to the prompt", async () => {
    const host = testHost({}, { stream: { messages: turns, scalars: {} } });
    host.app.prompt = prompt();
    await command("rewind").run(host.app, "");
    await host.pick("Add  the tide table");
    expect(host.top().options.lead).toEqual([
      "Removes 4 messages.",
      "Restores 2 files:",
      "  tides.ts",
      "  quay.ts"
    ]);
    await host.pick("Yes");
    expect(host.calls).toEqual([["rewindTo", { runId: "run-1" }]]);
    expect(host.app.prompt.getExpandedText()).toBe("Add\tthe tide table");
  });
});

describe("/copy", () => {
  it("puts the last answer in the clipboard, as it was written", async () => {
    const messages = [
      row(1, "assistant", [], { text: "old" }),
      row(2, "assistant", [], { text: "a\tb" })
    ];
    const host = testHost({}, { stream: { messages, scalars: {} } });
    await command("copy").run(host.app, "");
    const [, encoded] = /52;c;(.*)\x07/.exec(host.written.join(""))!;
    expect(Buffer.from(encoded!, "base64").toString()).toBe("a\tb");
  });
});

describe("/plan", () => {
  const plan = row(1, "assistant", [], {
    text: "## Steps\n\n1. Edit [tides.ts](file:///w/tides.ts)",
    planApproval: true
  });
  const open = async () => {
    const host = testHost({}, { stream: { messages: [plan], scalars: {} } });
    host.app.prompt = prompt();
    await command("plan").run(host.app, "");
    return host;
  };

  it("draws the Markdown without the file addresses", async () => {
    const host = await open();
    const text = stripVTControlCharacters(host.top().render(80).join("\n"));
    expect(text).toContain("tides.ts");
    expect(text).not.toContain("file://");
    expect(text).not.toContain("## ");
  });

  it("takes changes of several lines through the prompt", async () => {
    const host = await open();
    await host.pick("Request changes…");
    expect(host.boxes).toEqual([]);
    const session = newSession(host.app);
    await expect(send(session, "  ")).rejects.toThrow("Say what should change");
    await send(session, "First this.\nThen that.");
    await settle();
    expect(host.calls).toEqual([
      [
        "resolvePlanApproval",
        { messageId: "m1", decision: "request_changes", feedback: "First this.\nThen that." }
      ]
    ]);
    expect(host.app.notice).toBe("Changes requested");
  });
});
