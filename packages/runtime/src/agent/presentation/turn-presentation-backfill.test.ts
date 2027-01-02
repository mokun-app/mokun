import { describe, expect, it } from "vitest";

import type { MessagePresentation, TurnStepSnapshot } from "../../contracts/presentation-types.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { restoreSessionMessages } from "../../sessions/session-restore.js";
import { toFullProviderHistoryMessages, toProviderHistoryMessages } from "../history-utils.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";

let order = 0;
function row(
  role: StoreMessage["role"],
  extra: Partial<StoreMessage> = {},
  text = ""
): StoreMessage {
  order += 1;
  return { id: `m${order}`, order, createdAt: 1_700_000_000_000 + order, role, text, ...extra };
}
const user = (text = "compare the tide tables") => row("user", {}, text);
const calls = (...list: Array<[string, string, object?]>) =>
  row("assistant", {
    toolCalls: list.map(([id, name, args]) => ({
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(args ?? {}) }
    }))
  });
const tool = (callId: string | undefined, name: string, extra: Partial<StoreMessage> = {}) =>
  row(
    "tool",
    { toolName: name, ...(callId ? { toolCallId: callId } : {}), ...extra },
    "tide table"
  );
const answer = (text = "North is higher.", extra: Partial<StoreMessage> = {}) =>
  row("assistant", extra, text);
const stored = (extra: Partial<MessagePresentation> = {}): MessagePresentation => ({
  kind: "tool",
  phase: "completed",
  title: "T",
  summary: "S",
  icon: "mcp",
  ...extra
});
const step = (extra: Partial<TurnStepSnapshot>): TurnStepSnapshot => ({
  id: "s1",
  kind: "tool",
  phase: "completed",
  title: "T",
  summary: "",
  icon: "write",
  startedAt: 1,
  ...extra
});

const DIFF = "--- a/notes.md\n+++ b/notes.md\n@@ -1 +1,2 @@\n-old\n+new\n+more\n";

const history = (messages: StoreMessage[]) => [
  toFullProviderHistoryMessages({ messages } as never),
  toProviderHistoryMessages({ messages } as never, Number.MAX_SAFE_INTEGER)
];

/** Migrates, and holds what every backfill must: one pass is enough and history reads the same. */
function migrate(messages: StoreMessage[]): StoreMessage[] {
  const migrated = migrateTurnPresentations(messages).messages;
  const reloaded = restoreSessionMessages(JSON.parse(JSON.stringify(migrated)));
  expect(migrateTurnPresentations(migrated).changed).toBe(false);
  expect(migrateTurnPresentations(reloaded).changed).toBe(false);
  expect(history(migrated)).toEqual(history(messages));
  return migrated;
}

const steps = (messages: StoreMessage[]) =>
  messages.flatMap((message) => message.turnPresentation?.steps ?? []);
const rails = (messages: StoreMessage[]) =>
  messages.flatMap((message) => message.turnPresentation ?? []);
const visibleToolRows = (messages: StoreMessage[]) =>
  messages.filter((message) => message.role === "tool" && message.audience !== "control");
const stepsFor = (messages: StoreMessage[], callId: string | undefined) =>
  steps(messages).filter((entry) => entry.toolCallId === callId);

describe("app view and action lines of a restored step", () => {
  const view = { serverId: "demo", toolName: "show", resourceUri: "ui://demo" };
  const shown = () =>
    tool("a", "mcp_demo_show", {
      presentation: stored({
        actions: ["line one"],
        mcpApp: { ...view, result: { content: [{ type: "text", text: "body" }] } }
      })
    });

  it("copies both onto the rebuilt step, without the result body", () => {
    const [built] = steps(migrate([user(), shown(), answer()]));
    expect(built).toMatchObject({ actions: ["line one"], mcpApp: view });
    expect(built!.mcpApp).not.toHaveProperty("result");
  });

  it("tops up a rail this migration stored without them", () => {
    const rail = { turnId: "migrated_x", startedAt: 1, steps: [step({ toolCallId: "a" })] };
    const out = migrate([user(), shown(), answer("Done", { turnPresentation: rail })]);
    expect(steps(out)).toEqual([expect.objectContaining({ actions: ["line one"], mcpApp: view })]);
  });
});

describe("a call stored as a start row and a result row", () => {
  const pair = () => [
    user(),
    calls(["b", "read_file"]),
    tool("b", "read_file", { presentation: stored({ phase: "running", icon: "read" }) }),
    tool("b", "read_file", { presentation: stored({ icon: "read" }) }),
    answer()
  ];

  it("is one completed step, the start row kept as control", () => {
    const out = migrate(pair());
    expect(stepsFor(out, "b").map((entry) => entry.phase)).toEqual(["completed"]);
    expect(out.map((message) => message.audience)).toEqual([
      undefined,
      undefined,
      "control",
      undefined,
      undefined
    ]);
  });

  it("collapses the two steps an earlier migration stored", () => {
    const messages = pair();
    const rail = {
      turnId: "migrated_m",
      startedAt: 1,
      steps: [
        step({ id: `recon_tool_${messages[2]!.id}`, toolCallId: "b", phase: "cancelled" }),
        step({ id: `recon_tool_${messages[3]!.id}`, toolCallId: "b" })
      ]
    };
    messages[4] = { ...messages[4]!, turnPresentation: rail };
    expect(stepsFor(migrate(messages), "b").map((entry) => entry.phase)).toEqual(["completed"]);
  });

  it("leaves a call id the model issued twice as two calls", () => {
    const out = migrate([
      user(),
      calls(["c", "read_file"]),
      tool("c", "read_file"),
      calls(["c", "read_file"]),
      tool("c", "read_file"),
      answer()
    ]);
    expect(visibleToolRows(out)).toHaveLength(2);
  });
});

describe("line counts and the Files Changed card", () => {
  const write = (extra: Partial<StoreMessage> = {}) =>
    tool("w", "workspace_replace", { modelText: DIFF, ...extra });

  it("counts an old write row from its diff", () => {
    const out = migrate([
      user(),
      calls(["w", "workspace_replace", { path: "notes.md" }]),
      write(),
      answer()
    ]);
    expect(out[2]!.presentation).toMatchObject({ additions: 2, deletions: 1, countsInDiff: true });
    expect(rails(out)[0]!.filesChanged).toMatchObject({ totalAdditions: 2, totalDeletions: 1 });
  });

  it("counts a stored presentation and the stored rail that lack the numbers", () => {
    const rail = {
      turnId: "t",
      startedAt: 1,
      steps: [step({ toolCallId: "w", toolName: "workspace_replace", targetPath: "notes.md" })]
    };
    const out = migrate([
      user(),
      write({ presentation: stored({ icon: "write", targetPath: "notes.md" }) }),
      answer("Done", { turnPresentation: rail })
    ]);
    expect(out[1]!.presentation).toMatchObject({ additions: 2, deletions: 1 });
    expect(rails(out)[0]).toMatchObject({
      steps: [{ additions: 2, deletions: 1, countsInDiff: true }],
      filesChanged: { files: [{ path: "notes.md", additions: 2, deletions: 1 }] }
    });
  });

  it("flags a live row by the rule its step follows", () => {
    const built = (toolName: string) => buildToolPresentation({ toolName, phase: "completed" });
    expect(built("workspace_replace").countsInDiff).toBe(true);
    expect(built("read_file").countsInDiff).toBeUndefined();
  });
});

describe("written files of a stored row", () => {
  it("are stamped on the row that stored a presentation without them", () => {
    const out = migrate([
      user(),
      calls(["h", "workspace_create", { path: "artifacts/report.html", content: "a\nb" }]),
      tool("h", "workspace_create", {
        presentation: stored({ icon: "write" }),
        modelText: JSON.stringify({ success: true, path: "artifacts/report.html" })
      }),
      answer()
    ]);
    expect(out[2]!.presentation?.writtenFiles).toEqual(["artifacts/report.html"]);
  });
});

describe("every visible tool row has one step", () => {
  const earlierRail = () => ({
    turnId: "t",
    startedAt: 1,
    steps: [step({ toolCallId: "e1" })]
  });
  const transcript = () => [
    calls(["p", "read_file"]),
    tool("p", "read_file"),
    answer("Before any request."),
    user(),
    answer(""),
    tool(undefined, "read_file"),
    row("tool", {}, "⚙ something"),
    answer(),
    user(),
    answer("", { turnPresentation: earlierRail() }),
    tool("e1", "read_file"),
    calls(["e2", "read_file"]),
    tool("e2", "read_file"),
    answer(),
    user(),
    tool("l1", "read_file"),
    answer("Done", {
      turnPresentation: {
        turnId: "t2",
        startedAt: 1,
        steps: [step({ id: "think", kind: "thinking" })]
      }
    })
  ];

  it("covers rows of every old shape", () => {
    const out = migrate(transcript());
    const rows = visibleToolRows(out);
    expect(rows).toHaveLength(6);
    for (const toolRow of rows) {
      expect(toolRow.presentation).toBeDefined();
      expect(stepsFor(out, toolRow.toolCallId)).toHaveLength(1);
    }
  });

  it("gives a row without ids a derived call id and a generic title", () => {
    const out = migrate([user(), row("tool", { id: "bare" }, "⚙ something"), answer()]);
    expect(out[1]!.toolCallId).toBe("migrated_call_bare");
    expect(out[1]!.presentation).toMatchObject({
      title: "Working on the next step",
      phrases: { title: { key: "label.running_tool" } }
    });
    expect(stepsFor(out, "migrated_call_bare")).toHaveLength(1);
  });

  it("tells the model that a call left running has no result", () => {
    const left = (phase: "running" | "completed") =>
      row(
        "tool",
        {
          id: phase,
          toolCallId: phase,
          toolName: "shell_exec",
          presentation: {
            kind: "tool",
            phase,
            title: "Running a command",
            summary: "",
            icon: "terminal"
          }
        },
        "Running a command…"
      );
    const out = migrate([user(), left("running"), left("completed"), answer()]);
    expect(out[1]!.modelText).toBe("[shell_exec stopped before it finished: no result]");
    expect(out[2]!.modelText).toBeUndefined();
  });

  it("gives no shared call id to rows that have no id of their own", () => {
    const bare = () => ({ ...row("tool", {}, "x"), id: undefined as unknown as string });
    const out = migrateTurnPresentations([user(), bare(), bare(), answer()]).messages;
    expect(out.map((message) => message.toolCallId)).toEqual(out.map(() => undefined));
    expect(out.filter((message) => message.audience === "control")).toEqual([]);
  });

  it("names a call id on the step an earlier migration built without one", () => {
    const rail = { turnId: "migrated_y", startedAt: 1, steps: [step({ id: "recon_tool_bare" })] };
    const out = migrate([
      user(),
      tool(undefined, "read_file", { id: "bare" }),
      answer("Done", { turnPresentation: rail })
    ]);
    expect(steps(out)).toEqual([expect.objectContaining({ toolCallId: "migrated_call_bare" })]);
  });

  it("rebuilds a migrated rail whose steps lost their rows", () => {
    const rail = { turnId: "migrated_z", startedAt: 1, steps: [step({ id: "recon_tool_gone" })] };
    const out = migrate([
      user(),
      tool(undefined, "read_file", { id: "kept" }),
      answer("Done", { turnPresentation: rail })
    ]);
    expect(steps(out)).toEqual([expect.objectContaining({ toolCallId: "migrated_call_kept" })]);
  });

  it("leaves a turn without an assistant row with presentations and no rail", () => {
    const out = migrate([user(), tool("n", "read_file")]);
    expect(out[1]!.presentation).toBeDefined();
    expect(rails(out)).toEqual([]);
    expect(out).toHaveLength(2);
  });
});

describe("old harness lines and tool markup", () => {
  it("hides the enumerated notices and nothing that merely contains one", () => {
    const out = migrate([
      row("system", {}, "↩ Session restored (12 exchanges)."),
      row("system", {}, "  Generation stopped by user.\n"),
      row("system", {}, "Generation paused by user. Press [Enter] to resume."),
      row("system", {}, "Press [Enter] to resume the slideshow of your holiday"),
      user("generation stopped by user")
    ]);
    expect(out.map((message) => message.audience)).toEqual([
      "control",
      "control",
      "control",
      undefined,
      undefined
    ]);
  });

  const MARKUP = 'Checking now.\n<tool_call>{"name":"read_file","arguments":{}}</tool_call>';

  it("strips tool markup from the shown answer and keeps what history reads", () => {
    const out = migrate([user(), answer(MARKUP)]);
    expect(out[1]).toMatchObject({ text: "Checking now.", modelText: MARKUP });
  });

  it("keeps an answer that was only markup in history", () => {
    const only = '<tool_call>{"name":"read_file","arguments":{}}</tool_call>';
    const out = migrate([user(), answer(only)]);
    expect(out[1]).toMatchObject({ text: "", modelText: only });
  });

  it("links the stored rail's answer step like its message", () => {
    const authored = "Lift [1].";
    const rail = {
      turnId: "t",
      startedAt: 1,
      steps: [step({ kind: "answer", summary: authored, messageId: "cited" })]
    };
    const out = migrate([
      user(),
      answer(authored, {
        id: "cited",
        citations: [{ url: "https://kites.example/guide" }],
        turnPresentation: rail
      })
    ]);
    expect(out[1]!.text).toBe("Lift [1](<https://kites.example/guide>).");
    expect(steps(out)[0]!.summary).toBe(out[1]!.text);
  });
});

describe("stored web rows without a page list", () => {
  const url = "https://kites.example/guide";
  const page = "# Kite guide\n\nPick a line that matches the wind.";
  const webRow = (
    name: string,
    args: object,
    text: string,
    extra: Partial<MessagePresentation>
  ) => [
    user(),
    calls(["w1", name, args]),
    row("tool", { toolName: name, toolCallId: "w1", presentation: stored(extra) }, text),
    answer()
  ];
  const output = { detail: { output: { preview: page, truncated: false } } };

  it.each([
    ["web_collect", { urls: [url] }, JSON.stringify({ pages: [{ url, title: "Kite guide" }] })],
    ["download_file", { url }, JSON.stringify({ success: true, path: "uploads/guide.pdf", url })]
  ])("lists the pages of a stored %s row, once", (name, args, text) => {
    const messages = webRow(name, args, text, output);
    expect(migrateTurnPresentations(messages).changed).toBe(true);
    const restored = migrate(messages).find((message) => message.toolCallId === "w1");
    expect(restored?.presentation?.detail?.list?.records[0]?.url).toBe(url);
  });

  it("adds no list to a stored fetch row: it keeps showing its text", () => {
    const messages = webRow("web_fetch", { url }, page, output);
    const restored = migrate(messages).find((message) => message.toolCallId === "w1");
    expect(restored?.presentation?.detail).toEqual(output.detail);
  });

  it("leaves a row alone when nothing can be listed", () => {
    const messages = webRow("download_file", {}, page, output);
    const restored = migrate(messages).find((message) => message.toolCallId === "w1");
    expect(restored?.presentation?.detail).toEqual(output.detail);
  });

  it("leaves a failed row's detail as stored", () => {
    const failure = { detail: { failure: "HTTP 404" } };
    const messages = webRow("download_file", { url }, "Error: HTTP 404", failure);
    const restored = migrate(messages).find((message) => message.toolCallId === "w1");
    expect(restored?.presentation?.detail).toEqual(failure.detail);
  });
});
