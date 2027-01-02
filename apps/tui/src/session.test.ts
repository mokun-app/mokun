import { stripVTControlCharacters } from "node:util";

import { describe, expect, it } from "vitest";

import type { ChatStoreView } from "../../tauri-gui/src/application/chat-store.js";
import { INITIAL_CHAT_STORE_VIEW } from "../../tauri-gui/src/application/chat-store-view.js";

import type { StartOptions } from "./args.js";
import {
  applyStart,
  chatToOpen,
  newSession,
  resumeHint,
  serverWatch,
  stillRunningHint
} from "./session.js";
import { settle, testHost, testPrompt } from "./test-support/host.js";
import { HomeFooter } from "./ui/home.js";

const view = (extra: object = {}) =>
  ({
    ...INITIAL_CHAT_STORE_VIEW,
    focusedSessionId: "chat-7",
    stream: { messages: [{ id: "m1" }], scalars: {} },
    ...extra
  }) as unknown as ChatStoreView;

describe("the line on leaving", () => {
  it("says how to come back, with the folder only when it is another one", () => {
    expect(resumeHint(view(), "/w/harbour", "/w/harbour")).toBe(
      "Back to this chat: mokun -r chat-7"
    );
    expect(resumeHint(view(), "/w/old pier", "/w")).toBe(
      'Back to this chat: mokun "/w/old pier" -r chat-7'
    );
  });

  it("says nothing for a chat that holds nothing or is not saved", () => {
    const empty = view({ stream: { messages: [], scalars: {} } });
    expect(resumeHint(empty, "/w", "/w")).toBeNull();
    expect(resumeHint(view({ incognito: true }), "/w", "/w")).toBeNull();
  });
});

describe("arrow up after a start", () => {
  it("reaches what was sent in this project before, the chat on screen last", async () => {
    const sessions = [
      { id: "a", updatedAt: 3 },
      { id: "b", updatedAt: 2 },
      { id: "job", updatedAt: 4, headless: true }
    ];
    const messages = [
      { id: "m1", role: "user", text: "Add\tthe tide table" },
      { id: "m2", role: "assistant", text: "Done" },
      { id: "m3", role: "user", text: "steer", audience: "control" }
    ];
    const host = testHost(
      { listSessions: { sessions }, peekSession: { success: true, messages } },
      { focusedSessionId: "b" }
    );
    const history: string[] = [];
    host.app.prompt = testPrompt(host.app, history);
    await applyStart(newSession(host.app), {} as StartOptions);
    const peeked = host.calls.filter(([method]) => method === "peekSession");
    expect(peeked.map(([, params]) => params)).toEqual([{ id: "a" }, { id: "b" }]);
    expect(history).toEqual(["Add\tthe tide table", "Add\tthe tide table"]);
  });
});

describe("--continue", () => {
  const newest = (list: Array<Record<string, unknown>>) => chatToOpen(list, { continueLast: true });
  const script = (id: string, updatedAt: number, extra: object = {}) => ({
    id,
    updatedAt,
    headless: true,
    ...extra
  });

  it("passes over a script's chat nobody has opened", () => {
    expect(newest([{ id: "mine", updatedAt: 1 }, script("job", 2)])).toBe("mine");
    const opened = script("job", 2, { openedAt: "2026-03-02T08:00:00.000Z" });
    expect(newest([{ id: "mine", updatedAt: 1 }, opened])).toBe("job");
  });

  it("takes the newest of them when there is nothing else", () => {
    expect(newest([script("old", 1), script("new", 2)])).toBe("new");
  });

  it("still resumes one by id", () => {
    expect(chatToOpen([script("job", 2)], { continueLast: false, resume: "job" })).toBe("job");
  });
});

describe("a chat's draft", () => {
  it("stays with its chat", () => {
    const host = testHost();
    let text = "for the first";
    host.app.prompt = {
      getExpandedText: () => text,
      setText: (next: string) => void (text = next)
    } as never;
    host.app.switchChat("a", "b");
    expect(text).toBe("");
    text = "for the second";
    host.app.switchChat("b", "a");
    expect(text).toBe("for the first");
    host.app.switchChat("a", "b");
    expect(text).toBe("for the second");
  });
});

describe("servers on the start screen", () => {
  const footer = (failing: number | null, connected = 0) =>
    stripVTControlCharacters(
      new HomeFooter({
        view: () => view({ stream: { scalars: { mcpConnected: connected, mcpTotal: 9 } } }),
        rows: () => 20,
        folder: () => "~/harbour",
        version: "1.0.0",
        notice: () => null,
        mcpFailing: () => failing
      } as never)
        .render(100)
        .join("\n")
    );

  it("tells connecting from failed by what the runtime reports", () => {
    expect(footer(null)).toContain("○ 0/9 MCP connecting");
    expect(footer(2, 7)).toContain("● 7/9 MCP · /mcp");
    expect(footer(0, 8)).toContain("○ 8/9 MCP");
    expect(footer(null, 9)).toContain("● 9/9 MCP");
  });

  it("asks which failed once the counts change", async () => {
    const host = testHost(
      {
        listMcpServers: {
          servers: [{ name: "a", connectError: "no such file" }, { name: "b" }]
        }
      },
      { stream: { scalars: { mcpConnected: 0, mcpTotal: 2 } } }
    );
    const session = newSession(host.app);
    const watch = serverWatch(session);
    watch();
    watch();
    await settle();
    expect(session.mcpFailing).toBe(1);
    expect(host.calls).toHaveLength(1);
  });
});

describe("stillRunningHint", () => {
  const hint = (tasks: unknown[]) =>
    stillRunningHint({ call: async () => ({ tasks }) } as unknown as Parameters<
      typeof stillRunningHint
    >[0]);

  it("names the commands that go on, each by its first line", async () => {
    const tasks = [
      { taskId: "a", command: "cargo run --bin relay\n# port 4100", status: "running" },
      { taskId: "b", command: "cargo test", status: "completed" }
    ];
    expect(await hint(tasks)).toBe("Still running, /tasks stops it: cargo run --bin relay");
  });

  it("says nothing when nothing runs or the runtime is gone", async () => {
    expect(await hint([])).toBeNull();
    const gone = { call: () => Promise.reject(new Error("closed")) };
    expect(await stillRunningHint(gone as never)).toBeNull();
  });
});
