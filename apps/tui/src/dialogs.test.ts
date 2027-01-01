import { stripVTControlCharacters } from "node:util";

import { afterEach, describe, expect, it, vi } from "vitest";

import type { App } from "./app.js";
import { Dock } from "./boxes.js";
import { allowAlways, createDialogs } from "./dialogs.js";
import { settle, testHost, testPrompt } from "./test-support/host.js";
import { SETTLE_MS } from "./ui/panel.js";

/** Lets a box that just opened take an answer. */
const later = () => {
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + SETTLE_MS);
};
afterEach(() => void vi.restoreAllMocks());

type Choice = Parameters<typeof allowAlways>[2];

function recorder(failOn?: string) {
  const calls: Array<[string, unknown]> = [];
  const app = {
    call: async (method: string, params: unknown) => {
      calls.push([method, params]);
      if (method === failOn) throw new Error("disk full");
    }
  } as unknown as App;
  return { app, calls };
}

const choice = (kind: string, extra: object): Choice =>
  ({ id: kind, kind, label: kind, ...extra }) as unknown as Choice;

describe("allowAlways", () => {
  it("sends a remembered path with the answer itself", async () => {
    const { app, calls } = recorder();
    await allowAlways(app, "call-1", choice("path", { value: "src/" }));
    expect(calls).toEqual([
      ["resolvePermission", { allowed: true, toolCallId: "call-1", rememberPathPrefix: "src/" }]
    ]);
  });

  it("saves a command prefix before it allows", async () => {
    const { app, calls } = recorder();
    await allowAlways(app, "call-1", choice("prefix", { values: ["npm test"], scope: "project" }));
    expect(calls).toEqual([
      ["addAllowedCommands", { prefixes: ["npm test"], scope: "project", toolCallId: "call-1" }],
      ["resolvePermission", { allowed: true, toolCallId: "call-1" }]
    ]);
  });

  it("denies when the scope cannot be saved", async () => {
    const { app, calls } = recorder("allowMcpTools");
    await expect(
      allowAlways(app, "call-1", choice("mcpTool", { values: ["pantry/list"] }))
    ).rejects.toThrow("disk full");
    expect(calls.at(-1)).toEqual(["resolvePermission", { allowed: false, toolCallId: "call-1" }]);
  });
});

const permission = {
  toolCallId: "call-7",
  toolName: "shell",
  presentation: { title: "Run", subtitle: "npm test", alwaysLabel: "Always", alwaysOptions: [] }
};

describe("escape on a waiting ask", () => {
  it("closes the box without answering, and /answer brings it back", async () => {
    const host = testHost({}, { pendingPermission: permission });
    const sync = createDialogs(host.app);
    sync();
    later();
    host.app.dismissTop();
    sync();
    await settle();
    expect(host.boxes).toEqual([]);
    expect(host.calls).toEqual([]);
    host.app.reopenAsk();
    expect(host.boxes).toHaveLength(1);
  });
});

describe("deny with a reason", () => {
  function open(queue: unknown[] = []) {
    const host = testHost({}, { pendingPermission: permission, composerQueue: queue });
    const sent: string[] = [];
    host.app.store.sendMessage = async (text) => {
      sent.push(text);
      host.change({
        composerQueue: [{ id: "q1", text, steerable: true, steer: false, queuedAt: 0 }]
      });
      return { ok: true, queued: true };
    };
    createDialogs(host.app)();
    return { host, sent };
  }
  const type = (host: ReturnType<typeof testHost>, keys: string) => {
    for (const key of keys) host.app.boxes.docked()!.handleInput!(key);
  };

  it("lets the reason into the run before the denial ends the step", async () => {
    const { host, sent } = open();
    await host.pick("Deny with a reason…");
    expect(host.calls).toEqual([]);
    type(host, "use make\r");
    await settle();
    await settle();
    expect(sent).toEqual(["use make"]);
    expect(host.calls).toEqual([
      ["steerComposerQueue", { id: "q1" }],
      ["resolvePermission", { allowed: false, toolCallId: "call-7" }]
    ]);
  });

  it("answers nothing when the reason is not given", async () => {
    const { host } = open();
    await host.pick("Deny with a reason…");
    host.app.dismissTop();
    await settle();
    expect(host.calls).toEqual([]);
    expect(host.top().options.items.map((item) => item.label)).toContain("Allow once");
  });
});

describe("a waiting permission", () => {
  it("tells how far each remembered answer reaches, however long the command is", () => {
    const group = `node tools/tally.mjs ${"--berth north ".repeat(12)}`.trim();
    const option = { id: "prefix", kind: "prefix", value: group, help: "Always allow", group };
    const alwaysOptions = [
      { ...option, shortLabel: "In this project", label: "In this project" },
      {
        ...option,
        id: "prefix-everywhere",
        shortLabel: "In all projects",
        label: "In all projects"
      }
    ];
    const presentation = { ...permission.presentation, alwaysOptions };
    const host = testHost({}, { pendingPermission: { ...permission, presentation } });
    createDialogs(host.app)();
    const text = stripVTControlCharacters(host.top().render(80).join("\n"));
    expect(text).toContain("In this project");
    expect(text).toContain("In all projects");
  });

  it("shows the change in place of the call's text", () => {
    const diff = "--- a/quay.ts\n+++ b/quay.ts\n@@ -1 +1 @@\n-north\n+south";
    const presentation = { ...permission.presentation, preview: "quay.ts", diff };
    const host = testHost({}, { pendingPermission: { ...permission, presentation } });
    createDialogs(host.app)();
    const text = stripVTControlCharacters(host.top().render(80).join("\n"));
    expect(text).toContain("+ south");
    expect(host.top().options.lead).not.toContain("quay.ts");
  });

  it("says why it asks below the command", () => {
    const why = "Asked because the command reuses text from web pages.";
    const presentation = { ...permission.presentation, preview: "npm test", why };
    const host = testHost({}, { pendingPermission: { ...permission, presentation } });
    createDialogs(host.app)();
    const { lead = [] } = host.top().options;
    expect(lead.indexOf(why)).toBeGreaterThan(lead.lastIndexOf("npm test"));
  });

  it("lets an escape pressed as it appears stop the run, and a later one only close it", async () => {
    const early = testHost({}, { pendingPermission: permission });
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      createDialogs(early.app)();
      early.top().handleInput("\x1b");
      await settle();
      expect(early.calls).toEqual([["cancel", undefined]]);
      const late = testHost({}, { pendingPermission: permission });
      createDialogs(late.app)();
      clock.mockReturnValue(now + SETTLE_MS);
      late.top().handleInput("\x1b");
      await settle();
      expect(late.calls).toEqual([]);
      expect(late.boxes).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  });

  it("does not open under the fingers of someone typing", () => {
    vi.useFakeTimers();
    try {
      const host = testHost({}, { pendingPermission: permission });
      host.app.lastTyped = Date.now();
      createDialogs(host.app)();
      expect(host.boxes).toEqual([]);
      vi.advanceTimersByTime(1_000);
      expect(host.boxes).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("typing into a box that opened by itself", () => {
  function open(view: Record<string, unknown> = { pendingPermission: permission }) {
    const host = testHost({}, view);
    host.app.prompt = testPrompt(host.app);
    const sync = createDialogs(host.app);
    sync();
    return { host, sync };
  }

  it("puts the text into the prompt and comes back once that is empty again", () => {
    vi.useFakeTimers();
    try {
      const { host, sync } = open();
      host.top().handleInput("w");
      expect(host.boxes).toEqual([]);
      expect(host.app.prompt!.getExpandedText()).toBe("w");
      vi.advanceTimersByTime(5_000);
      sync();
      expect(host.boxes).toEqual([]);
      host.app.prompt!.setText("");
      vi.advanceTimersByTime(1_000);
      expect(host.boxes).toHaveLength(1);
      expect(host.calls).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves a box open that a command of the person's opened meanwhile", () => {
    vi.useFakeTimers();
    try {
      const { host } = open();
      host.top().handleInput("/");
      host.app.prompt!.setText("");
      const { close } = host.app.reader({ title: "Usage", lines: () => [] });
      vi.advanceTimersByTime(5_000);
      expect(host.boxes).toHaveLength(1);
      expect((host.top() as { options?: { title?: string } }).options?.title).toBe("Usage");
      close();
      vi.advanceTimersByTime(1_000);
      expect(host.top().options.title).toBe("Run");
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers nothing with an enter that was already on its way", async () => {
    const { host } = open();
    host.top().handleInput("\r");
    await settle();
    expect(host.calls).toEqual([]);
    later();
    host.top().handleInput("\r");
    await settle();
    expect(host.calls).toEqual([["resolvePermission", { allowed: true, toolCallId: "call-7" }]]);
  });
});

describe("a finished plan", () => {
  const plan = { id: "m2", order: 2, role: "assistant", text: "1. Dredge", planApproval: true };
  const view = (generating: boolean) => ({
    stream: { messages: [plan], scalars: { generating } }
  });

  it("opens once when its run is over, and not again after it was closed", () => {
    const host = testHost({}, view(true));
    const sync = createDialogs(host.app);
    sync();
    expect(host.boxes).toEqual([]);
    host.change(view(false));
    sync();
    expect(host.top().options.items.map((item) => item.label)).toEqual([
      "Approve and start",
      "Request changes…"
    ]);
    host.app.dismissTop();
    sync();
    expect(host.boxes).toEqual([]);
  });
});

describe("a question with several answers", () => {
  const pendingUserInput = {
    id: "q-2",
    kind: "choice",
    question: "Which boats?",
    options: [
      { id: "a", label: "Cutter" },
      { id: "b", label: "Ferry" }
    ],
    multiSelect: true,
    allowFreeform: false
  };

  it("ticks with space and sends what is ticked", async () => {
    const host = testHost({}, { pendingUserInput });
    createDialogs(host.app)();
    later();
    host.top().handleInput(" ");
    host.top().handleInput("\x1b[B");
    host.top().handleInput(" ");
    expect(host.top().options.items.map((item) => item.label)).toEqual([
      "[✓] Cutter",
      "[✓] Ferry",
      "Send"
    ]);
    host.top().handleInput("\r");
    await settle();
    expect(JSON.stringify(host.calls)).toMatch(/Cutter.*Ferry/);
  });

  it("takes the highlighted row when nothing is ticked", async () => {
    const host = testHost({}, { pendingUserInput });
    createDialogs(host.app)();
    later();
    host.top().handleInput("\x1b[B");
    host.top().handleInput("\r");
    await settle();
    expect(JSON.stringify(host.calls)).toContain("Ferry");
    expect(JSON.stringify(host.calls)).not.toContain("Cutter");
  });
});

describe("a questionnaire step", () => {
  it("sends the number of the step it answers", async () => {
    const host = testHost(
      {},
      {
        pendingUserInput: {
          id: "q-1",
          kind: "choice",
          question: "Which quay?",
          options: [{ id: "n", label: "North" }],
          allowFreeform: false,
          stepLabel: "2/3",
          walk: { isFirst: false, isLast: false }
        },
        stream: { scalars: { pendingUserInput: { stepIndex: 1 } } }
      }
    );
    createDialogs(host.app)();
    await host.pick("North");
    expect(host.calls).toEqual([
      [
        "resolveUserInput",
        { id: "q-1", then: "next", answer: "North", optionId: "n", stepIndex: 1 }
      ]
    ]);
  });
});

describe("an ask in the prompt's place", () => {
  it("ticks by click and sends with its own row", async () => {
    const pendingUserInput = {
      id: "q-3",
      kind: "choice",
      question: "Which boats?",
      options: [{ id: "a", label: "Cutter" }],
      multiSelect: true,
      allowFreeform: false
    };
    const host = testHost({}, { pendingUserInput });
    createDialogs(host.app)();
    expect(host.app.boxes.docked()).toBe(host.top());
    await host.pick("Send");
    expect(host.calls).toEqual([]);
    host.top().options.items[0]!.click!();
    await host.pick("Send");
    expect(JSON.stringify(host.calls)).toContain("Cutter");
  });

  it("takes no click in the moment it appears", () => {
    vi.useFakeTimers();
    try {
      const host = testHost({}, { pendingPermission: permission });
      createDialogs(host.app)();
      const dock = new Dock(host.app.boxes);
      const y = dock.render(80).findIndex((row) => row.includes("Allow once"));
      const at = { x: 6, y, screenX: 6, screenY: y, width: 80, height: 20 };
      const keys = { shift: false, alt: false, ctrl: false };
      dock.handleMouse({ ...at, ...keys, type: "click", button: "left" });
      expect(host.calls).toEqual([]);
      vi.advanceTimersByTime(1_000);
      dock.handleMouse({ ...at, ...keys, type: "click", button: "left" });
      expect(host.calls).toEqual([["resolvePermission", { allowed: true, toolCallId: "call-7" }]]);
    } finally {
      vi.useRealTimers();
    }
  });
});
