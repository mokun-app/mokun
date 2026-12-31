import { mkdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { forkedMessages, forkTitle } from "./session-fork.js";
import { sessionWorkingFolder } from "./session-grants.js";
import { defaultSettings, getSessionsDir, loadSession, saveSession } from "../agent/theme.js";
import { makeTempDir } from "@mokun/core/test-support";

const previousHome = process.env.HOME;

describe("forkedMessages", () => {
  const messages = [
    { id: "u1", role: "user", text: "one" },
    { id: "a1", role: "assistant", text: "ok" },
    { id: "u2", role: "user", text: "two" },
    { id: "a2", role: "assistant", text: "later" }
  ];

  it("keeps an answer with its question", () => {
    const forked = forkedMessages(messages, "a1");
    expect(forked.messages.map((message) => message.id)).toEqual(["u1", "a1"]);
    expect(forked.draft).toBeUndefined();
  });

  it("keeps the tool rows behind an answer", () => {
    const rows = [...messages.slice(0, 2), { id: "t1", role: "tool" }, ...messages.slice(2)];
    expect(forkedMessages(rows, "a1").messages.map((message) => message.id)).toEqual([
      "u1",
      "a1",
      "t1"
    ]);
  });

  it("hands nothing back from a row the runtime wrote", () => {
    const rows = [
      ...messages,
      { id: "n1", role: "user", text: "Check failed", pullRequestNews: {} }
    ];
    expect(forkedMessages(rows, "n1")).toEqual({ messages });
  });

  it("stops before a user message and hands its text back", () => {
    const forked = forkedMessages(messages, "u2");
    expect(forked.messages.map((message) => message.id)).toEqual(["u1", "a1"]);
    expect(forked.draft).toBe("two");
    expect(forkedMessages(messages, "u1")).toEqual({ messages: [], draft: "one" });
  });

  it("counts the files of the message that stay behind", () => {
    const withFiles = { ...messages[2]!, attachmentPaths: ["a.png"], documentAttachments: [{}] };
    expect(forkedMessages([withFiles], "u2").filesLeftOut).toBe(2);
  });

  it("throws when the message is missing", () => {
    expect(() => forkedMessages(messages, "gone")).toThrow(/message to fork from/);
  });
});

describe("forkTitle", () => {
  const messages = [{ role: "user", text: "sort the seeds" }];

  it("numbers the source's name and skips numbers in use", () => {
    expect(forkTitle({ title: "Seed order", messages }, [])).toBe("Seed order (2)");
    expect(forkTitle({ title: "Seed order (2)", messages }, ["Seed order (2)"])).toBe(
      "Seed order (3)"
    );
  });

  it("leaves a title that is only the first line to the model", () => {
    expect(forkTitle({ title: "sort the seeds", messages }, [])).toBeUndefined();
  });
});

describe("fork persistence", () => {
  beforeEach(async () => {
    const home = await makeTempDir("mokun-fork-home-");
    process.env.HOME = home;
    await mkdir(getSessionsDir(), { recursive: true });
  });

  afterEach(() => {
    if (previousHome === undefined) delete process.env.HOME;
    else process.env.HOME = previousHome;
  });

  it("writes a new session without mutating the source", () => {
    const sourceId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const forkId = "ffffffff-1111-4ccc-8ddd-eeeeeeeeeeee";
    const messages = [
      { id: "u1", role: "user", text: "hello", createdAt: 1 },
      { id: "a1", role: "assistant", text: "hi", createdAt: 2 },
      { id: "u2", role: "user", text: "again", createdAt: 3 },
      { id: "a2", role: "assistant", text: "later", createdAt: 4 }
    ];
    saveSession(sourceId, { messages }, defaultSettings, "/tmp/project");
    const { messages: prefix } = forkedMessages(messages, "a1");
    saveSession(
      forkId,
      {
        messages: prefix,
        todos: [],
        activeTodoObligationEpochId: null,
        contextEpoch: null,
        chatMcpServers: ["github"],
        workingFolder: "/tmp/cowork"
      },
      defaultSettings,
      "/tmp/project"
    );

    const source = loadSession(sourceId);
    const fork = loadSession(forkId);
    expect(source?.messages).toHaveLength(4);
    expect(fork?.messages.map((message) => message.id)).toEqual(["u1", "a1"]);
    expect(fork?.workspaceRoot).toBe("/tmp/project");
    expect(fork?.chatMcpServers).toEqual(["github"]);
    expect(fork?.workingFolder).toBe("/tmp/cowork");
    expect(fork?.grants).toEqual([
      {
        id: "working-folder:/tmp/cowork",
        path: "/tmp/cowork",
        access: "write",
        origin: "working-folder",
        label: "cowork"
      }
    ]);
    expect(fork?.id).toBe(forkId);
  });
});

describe("session grants migration", () => {
  it("reads the working folder from grants, else from the legacy field", () => {
    expect(sessionWorkingFolder({ workingFolder: "/tmp/legacy" })).toBe("/tmp/legacy");
    expect(
      sessionWorkingFolder({
        workingFolder: "/tmp/legacy",
        grants: [{ origin: "working-folder", path: "/tmp/new", access: "write" }]
      })
    ).toBe("/tmp/new");
    // A foreign origin or a read grant is never the working folder.
    expect(
      sessionWorkingFolder({ grants: [{ origin: "mcp", path: "/tmp/x", access: "write" }] })
    ).toBeNull();
    expect(
      sessionWorkingFolder({
        grants: [{ origin: "project-context", path: "/tmp/r", access: "write" }]
      })
    ).toBeNull();
    expect(sessionWorkingFolder(null)).toBeNull();
  });
});
