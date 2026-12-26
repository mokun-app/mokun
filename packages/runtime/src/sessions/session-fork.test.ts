import { mkdir } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { sliceMessagesThroughUserMessage } from "./session-fork.js";
import { sessionWorkingFolder } from "./session-grants.js";
import { defaultSettings, getSessionsDir, loadSession, saveSession } from "../agent/theme.js";
import { makeTempDir } from "@mokun/core/test-support";

const previousHome = process.env.HOME;

describe("sliceMessagesThroughUserMessage", () => {
  it("keeps the prefix through the user message and leaves later turns out", () => {
    const messages = [
      { id: "u1", role: "user", text: "one" },
      { id: "a1", role: "assistant", text: "ok" },
      { id: "u2", role: "user", text: "two" },
      { id: "a2", role: "assistant", text: "later" }
    ];
    const prefix = sliceMessagesThroughUserMessage(messages, "u2");
    expect(prefix.map((message) => message.id)).toEqual(["u1", "a1", "u2"]);
  });

  it("throws when the user message is missing", () => {
    expect(() => sliceMessagesThroughUserMessage([{ id: "a1", role: "assistant" }], "u1")).toThrow(
      /user message/
    );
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
    const prefix = sliceMessagesThroughUserMessage(messages, "u2");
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
    expect(fork?.messages.map((message) => message.id)).toEqual(["u1", "a1", "u2"]);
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
