import { mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import { sessionCommands } from "./sessions.js";

const command = (name: string) => sessionCommands.find((entry) => entry.name === name)!;

describe("/sessions", () => {
  const now = Date.now();
  const list = {
    listSessions: {
      sessions: [
        { id: "a", title: "Pinned", updatedAt: 1, pinnedAt: 5 },
        { id: "b", title: "Newest", updatedAt: now },
        { id: "c", title: "Older", updatedAt: 3 },
        { id: "d", title: "Put away", updatedAt: now, archivedAt: now }
      ]
    }
  };
  const rows = (host: ReturnType<typeof testHost>) =>
    host.top().options.items.map((item) => `${item.section}: ${item.label}`);

  it("offers a new chat, then the project's chats by date, however old a pinned one is", async () => {
    const host = testHost(list);
    await command("sessions").run(host.app, "");
    expect(rows(host)).toEqual([
      "Start: New chat",
      "Pinned: Pinned",
      "Today: Newest",
      "Older: Older"
    ]);
    await host.pick("Older");
    expect(host.calls.at(-1)).toEqual(["switchSession", { id: "c" }]);
    expect(host.boxes).toHaveLength(0);
  });

  it("shows the archive on its own key and brings a chat back from it", async () => {
    const host = testHost(list);
    await command("sessions").run(host.app, "");
    const { options } = host.top();
    const press = (key: string, index: number) =>
      options.keys!.find((entry) => entry.key === key)!.run(options.items[index]!, index);
    press("tab", 0);
    expect(rows(host)).toEqual(["Archive: New chat", "Today: Put away"]);
    press("ctrl+a", 1);
    await settle();
    expect(host.calls).toContainEqual(["setSessionArchived", { id: "d", archived: false }]);
  });

  it("says which chats a script started, opened or not", async () => {
    const host = testHost({
      listSessions: {
        sessions: [
          { id: "a", title: "Job", updatedAt: now, headless: true },
          { id: "b", title: "Seen", updatedAt: now, headless: true, openedAt: "2026-03-02" },
          { id: "c", title: "Mine", updatedAt: now }
        ]
      }
    });
    await command("sessions").run(host.app, "");
    const hint = (label: string) =>
      host.top().options.items.find((item) => item.label === label)?.hint;
    expect(hint("Job")).toMatch(/^script · /);
    expect(hint("Seen")).toMatch(/^script · /);
    expect(hint("Mine")).not.toContain("script");
  });

  it("names the chats that work or wait", async () => {
    const host = testHost(list, {
      sessionActivity: { b: { status: "running" }, c: { status: "waiting_permission" } }
    });
    await command("sessions").run(host.app, "");
    const hint = (label: string) =>
      host.top().options.items.find((item) => item.label === label)?.hint;
    expect(hint("Newest")).toContain("Generating response");
    expect(hint("Older")).toContain("Needs approval");
  });
});

describe("/search", () => {
  const hit = (kind: string, id: string, title: string, extra: object = {}) => ({
    kind,
    id,
    title,
    subtitle: "",
    score: 1,
    modifiedAt: 0,
    ...extra
  });
  const result = {
    query: "tide",
    chats: [hit("chat", "chat-1", "Tide chart")],
    artifacts: [
      hit("artifact", "/w/a.md", "a.md", { sessionId: "chat-2" }),
      hit("artifact", "/w/b.md", "b.md", { absolutePath: "/w/b.md" })
    ],
    projects: [hit("project", "p-1", "Harbour")]
  };

  async function open() {
    const host = testHost({ searchEverything: result });
    await command("search").run(host.app, "tide");
    await settle();
    return host;
  }

  it("asks for this folder's chats and files", async () => {
    const host = await open();
    expect(host.calls[0]).toEqual([
      "searchEverything",
      { query: "tide", scope: "workspace", kinds: ["chat", "artifact"], fresh: true }
    ]);
  });

  it("switches only to a chat: the hit itself or the one that made the file", async () => {
    for (const [label, id] of [
      ["Tide chart", "chat-1"],
      ["a.md", "chat-2"]
    ]) {
      const host = await open();
      await host.pick(label!);
      expect(host.calls.at(-1)).toEqual(["switchSession", { id }]);
    }
  });

  it("offers no switch for a file without a chat or for a project", async () => {
    const host = await open();
    const rows = host
      .top()
      .options.items.filter((item) => ["b.md", "Harbour"].includes(item.label));
    expect(rows.map((item) => item.run)).toEqual([undefined, undefined]);
  });
});

describe("/export", () => {
  afterEach(() => vi.unstubAllEnvs());

  /** A home folder with a download folder in it, and the chat's project beside it. */
  function folders(answer: Record<string, unknown>) {
    const home = makeTempDirSync("tui-home-");
    const folder = makeTempDirSync("tui-export-");
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    mkdirSync(`${home}/Downloads`);
    const host = testHost({ exportSession: { success: true, ...answer } });
    Object.assign(host.app, { folder });
    return { host, downloads: `${home}/Downloads`, folder, home };
  }

  it("leaves the project alone and names the file so that a shell takes it unquoted", async () => {
    const { host, downloads, folder } = folders({
      filename: "Explain @src-tides.ts.md",
      content: "tide"
    });
    await command("export").run(host.app, "");
    await command("export").run(host.app, "");
    expect(readdirSync(folder)).toEqual([]);
    expect(readdirSync(downloads).sort()).toEqual([
      "Explain-src-tides.ts-2.md",
      "Explain-src-tides.ts.md"
    ]);
  });

  it("writes the file as the runtime sent it, tabs included", async () => {
    const { host, home } = folders({ filename: "chat.markdown", content: "a\tb\n\u001b[1mc" });
    rmSync(`${home}/Downloads`, { recursive: true });
    await command("export").run(host.app, "");
    expect(readFileSync(`${home}/chat.markdown`, "utf8")).toBe("a\tb\n\u001b[1mc");
    expect(host.app.notice).toBe("Saved ~/chat.markdown");
  });

  it("takes a file name, whose ending chooses the format", async () => {
    const folder = makeTempDirSync("tui-export-");
    const host = testHost({ exportSession: { success: true, content: "<p>tide</p>" } });
    Object.defineProperty(host.app, "folder", { value: folder });
    await command("export").run(host.app, "notes.html");
    expect(host.calls).toEqual([["exportSession", { format: "html" }]]);
    expect(readFileSync(`${folder}/notes.html`, "utf8")).toBe("<p>tide</p>");
    expect(host.app.notice).toBe(`Saved ${folder}/notes.html`);
    rmSync(folder, { recursive: true, force: true });
  });
});
