import { readFileSync, rmSync } from "node:fs";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { settle, testHost } from "../test-support/host.js";
import { sessionCommands } from "./sessions.js";

const command = (name: string) => sessionCommands.find((entry) => entry.name === name)!;

describe("/sessions", () => {
  it("keeps the runtime's order, however old a pinned chat is", async () => {
    const host = testHost({
      listSessions: {
        sessions: [
          { id: "a", title: "Pinned", updatedAt: 1, pinnedAt: 5 },
          { id: "b", title: "Newest", updatedAt: 9 },
          { id: "c", title: "Older", updatedAt: 3 }
        ]
      }
    });
    await command("sessions").run(host.app, "");
    expect(host.top().options.items.map((item) => item.label)).toEqual([
      "Pinned",
      "Newest",
      "Older"
    ]);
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
  it("writes the file as the runtime sent it, tabs included", async () => {
    const folder = makeTempDirSync("tui-export-");
    const host = testHost({
      exportSession: { success: true, filename: "chat.markdown", content: "a\tb\n\u001b[1mc" }
    });
    Object.defineProperty(host.app, "folder", { value: folder });
    await command("export").run(host.app, "");
    expect(readFileSync(`${folder}/chat.markdown`, "utf8")).toBe("a\tb\n\u001b[1mc");
    expect(host.app.notice).toBe("Saved chat.markdown");
    rmSync(folder, { recursive: true, force: true });
  });
});
