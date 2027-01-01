import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import { settle, testHost, testPrompt } from "../test-support/host.js";
import { send, newSession } from "../session.js";
import { chatCommands, cycleMode, offeredTurns } from "./chat.js";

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

  it("forks before a message and offers one row for each", async () => {
    const answer = { success: true, sessionId: "copy", draft: "user 1" };
    const host = testHost({ forkSession: answer }, view(false));
    await command("fork").run(host.app, "");
    expect(host.top().options.items.map((item) => item.label)).toEqual(["user 1"]);
    await host.pick("user 1");
    expect(host.calls).toEqual([["forkSession", { messageId: "m1" }]]);
    await settle();
    expect(host.app.draft.swap("a", "copy", "")).toBe("user 1");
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

describe("/rewind", () => {
  const turns = [
    row(1, "user", ["rewind"], { checkpointRunId: "run-1", text: "Add\tthe tide table" }),
    row(2, "assistant", [], changed(["tides.ts", "quay.ts"])),
    row(3, "user", []),
    row(4, "assistant", [], changed(["quay.ts"]))
  ];

  it("names what goes, then gives the message's text back to the prompt", async () => {
    const host = testHost({}, { stream: { messages: turns, scalars: {} } });
    host.app.prompt = testPrompt(host.app);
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

  it("takes the last rewind back while the runtime offers it", async () => {
    const notice = row(5, "system", ["undoRewind"], { text: "Checkpoint restored" });
    const host = testHost({}, { stream: { messages: [...turns, notice], scalars: {} } });
    await command("rewind").run(host.app, "");
    await host.pick("Undo the last rewind");
    expect(host.calls).toEqual([["undoRewind", {}]]);
  });
});

describe("/edit", () => {
  const turns = (extra: object) => [
    row(1, "user", ["edit"], { text: "Add the tide table", ...extra }),
    row(2, "assistant", [], changed(["tides.ts", "quay.ts"]))
  ];
  const start = async (messages: unknown[], answers: Record<string, unknown> = {}) => {
    const host = testHost(answers, { stream: { messages, scalars: {} } });
    host.app.prompt = testPrompt(host.app);
    await command("edit").run(host.app, "");
    await host.pick("Add the tide table");
    const sent = send(newSession(host.app), "Add the moon phases");
    sent.catch(() => {});
    await settle();
    return { host, sent };
  };
  const params = (extra: object = {}) => ({
    messageId: "m1",
    text: "Add the moon phases",
    attachments: [],
    keepOriginalAttachments: true,
    ...extra
  });

  it.each<[string, object]>([
    ["Restore the files, then send", { restoreFiles: true }],
    ["Keep the files and send", {}]
  ])("names the changed files and takes %s", async (choice, extra) => {
    const { host, sent } = await start(turns({ checkpointRunId: "run-1" }));
    expect(host.top().options.lead).toEqual(["  tides.ts", "  quay.ts"]);
    expect(host.calls).toEqual([]);
    await host.pick(choice);
    await sent;
    expect(host.calls).toEqual([["editUserMessage", params(extra)]]);
    expect(host.app.draft.editing).toBeNull();
  });

  it("sends nothing and stays in the edit on escape", async () => {
    const { host, sent } = await start(turns({ checkpointRunId: "run-1" }));
    host.top().handleInput("\x1b");
    await expect(sent).rejects.toThrow("Not sent");
    expect(host.boxes).toEqual([]);
    expect(host.calls).toEqual([]);
    expect(host.app.draft.editing).not.toBeNull();
  });

  it("stays in the edit when the restore is refused", async () => {
    const answers = { editUserMessage: { success: false, reason: "Changed since: tides.ts" } };
    const { host, sent } = await start(turns({ checkpointRunId: "run-1" }), answers);
    await host.pick("Restore the files, then send");
    await expect(sent).rejects.toThrow("Changed since: tides.ts");
    expect(host.app.draft.editing).not.toBeNull();
  });

  it("does not ask where nothing was changed", async () => {
    const [asked] = turns({ checkpointRunId: "run-1" });
    const { host, sent } = await start([asked, row(2, "assistant", [])]);
    await sent;
    expect(host.boxes).toEqual([]);
    expect(host.calls).toEqual([["editUserMessage", params()]]);
  });

  it("says that the changes stay where the message has no checkpoint", async () => {
    const host = testHost({}, { stream: { messages: turns({}), scalars: {} } });
    host.app.prompt = testPrompt(host.app);
    await command("edit").run(host.app, "");
    await host.pick("Add the tide table");
    expect(host.app.draft.editing?.label).toBe("Editing an earlier message · file changes stay");
    await send(newSession(host.app), "Add the moon phases");
    expect(host.boxes).toEqual([]);
    expect(host.calls).toEqual([["editUserMessage", params()]]);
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
    host.app.prompt = testPrompt(host.app);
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
    // The box is gone; the plan stands in the chat above the prompt.
    expect(host.app.draft.editing?.escape).toContain("pgup");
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

describe("shift+tab", () => {
  it("never reaches the mode that asks for nothing, and leaves it for the default", () => {
    const next = {
      "accept-edits": "plan",
      plan: "ask",
      ask: "accept-edits",
      "full-auto": "accept-edits"
    } as const;
    for (const [from, mode] of Object.entries(next)) {
      const host = testHost({}, { approvalMode: from as keyof typeof next });
      cycleMode(host.app);
      expect(host.calls).toEqual([["setApprovalMode", { mode }]]);
    }
  });
});
