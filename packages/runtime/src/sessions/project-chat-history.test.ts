import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./session-store.js", () => ({
  listSessions: vi.fn(),
  loadSession: vi.fn()
}));

import { loadSession, listSessions } from "./session-store.js";
import { prepareControllerTools } from "../agent/prepare-tools.js";
import {
  isProjectChatHistoryEnabled,
  listProjectChats,
  projectChatHistory,
  readProjectChat,
  searchProjectChats,
  type ProjectChatSearch
} from "./project-chat-history.js";
import { handleProjectChatTool } from "../tools/definitions/handlers/project-chat-tool-handlers.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const mockedListSessions = vi.mocked(listSessions);
const mockedLoadSession = vi.mocked(loadSession);

describe("project chat history", () => {
  const temporaryRoots: string[] = [];

  afterEach(() => {
    vi.clearAllMocks();
    for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  function workspace(projectId: string): string {
    const root = makeTempDirSync("mokun-project-chat-");
    temporaryRoots.push(root);
    mkdirSync(root, { recursive: true });
    writeFileSync(
      path.join(root, ".mokun-chat-project.json"),
      JSON.stringify({ id: projectId, name: projectId })
    );
    return root;
  }

  it("disables history for the shared Mokun Chat project", () => {
    const root = workspace("default-chat");

    expect(isProjectChatHistoryEnabled(root)).toBe(false);
    expect(listProjectChats({ workspaceRoot: root })).toEqual([]);
    expect(readProjectChat({ workspaceRoot: root, sessionId: "sibling" })).toBeNull();
    expect(mockedListSessions).not.toHaveBeenCalled();
  });

  it("lists sibling chats, excludes the active chat, and reads only conversation roles", () => {
    const root = workspace("project-a");
    mockedListSessions.mockReturnValue([
      {
        id: "active",
        title: "Current chat",
        updatedAt: 3,
        messageCount: 2,
        workspaceRoot: root
      },
      {
        id: "sibling",
        title: "Roadmap discussion",
        updatedAt: 2,
        messageCount: 3,
        workspaceRoot: root
      },
      {
        id: "other-project",
        title: "Should not be returned",
        updatedAt: 1,
        messageCount: 1,
        workspaceRoot: "/other-project"
      }
    ]);
    mockedLoadSession.mockImplementation((id) => {
      if (id === "sibling") {
        return {
          id,
          title: "Roadmap discussion",
          createdAt: 1,
          updatedAt: 2,
          settings: {} as never,
          messages: [
            { role: "user", text: "We discussed the roadmap.", createdAt: 1 },
            { role: "tool", text: "internal tool output", createdAt: 2 },
            { role: "assistant", text: "The next milestone is Q4.", createdAt: 3 }
          ]
        };
      }
      return null;
    });

    expect(listProjectChats({ workspaceRoot: root, currentSessionId: "active" })).toEqual([
      {
        id: "sibling",
        title: "Roadmap discussion",
        updatedAt: 2,
        messageCount: 3,
        preview: "We discussed the roadmap."
      }
    ]);
    expect(
      readProjectChat({
        workspaceRoot: root,
        currentSessionId: "active",
        sessionId: "sibling"
      })
    ).toMatchObject({
      id: "sibling",
      messages: [
        { role: "user", text: "We discussed the roadmap." },
        { role: "assistant", text: "The next milestone is Q4." }
      ],
      truncated: false
    });
    expect(
      readProjectChat({
        workspaceRoot: root,
        currentSessionId: "active",
        sessionId: "active"
      })
    ).toBeNull();
  });

  it.each([
    ["Latin", "Über die Übersicht", "UBERSICHT"],
    ["Cyrillic", "Обсудили ПЛАН релиза", "план"],
    ["Han", "我们讨论了发布计划", "发布计划"]
  ])("finds a chat by a case- and accent-folded query, in any script (%s)", (_s, text, query) => {
    const root = workspace("project-b");
    mockedListSessions.mockReturnValue([
      { id: "s1", title: undefined, updatedAt: 1, messageCount: 1, workspaceRoot: root } as never
    ]);
    mockedLoadSession.mockReturnValue({
      id: "s1",
      createdAt: 1,
      updatedAt: 1,
      settings: {} as never,
      messages: [{ role: "user", text, createdAt: 1 }]
    } as never);
    expect(listProjectChats({ workspaceRoot: root, query })).toMatchObject([
      { id: "s1", preview: text }
    ]);
  });

  it("matches a query against the words it shows, not against link addresses", () => {
    const root = workspace("project-links");
    mockedListSessions.mockReturnValue([
      { id: "s1", title: "Kites", updatedAt: 1, messageCount: 1, workspaceRoot: root } as never
    ]);
    mockedLoadSession.mockReturnValue({
      id: "s1",
      createdAt: 1,
      updatedAt: 1,
      settings: {} as never,
      messages: [
        {
          role: "assistant",
          text: "Lift [1](<https://zephyr.example/guide>).",
          modelText: "Lift [1].",
          createdAt: 1
        }
      ]
    } as never);
    expect(listProjectChats({ workspaceRoot: root, query: "zephyr" })).toEqual([]);
    expect(listProjectChats({ workspaceRoot: root, query: "lift" })).toMatchObject([
      { id: "s1", preview: "Lift [1]." }
    ]);
  });

  function threeChats(root: string): void {
    mockedListSessions.mockReturnValue(
      ["active", "pricing", "hiring"].map(
        (id, index) =>
          ({
            id,
            title: `Chat ${id}`,
            updatedAt: index,
            messageCount: 1,
            workspaceRoot: root
          }) as never
      )
    );
    mockedLoadSession.mockImplementation(
      (id: string) =>
        ({
          id,
          createdAt: 1,
          updatedAt: 1,
          settings: {} as never,
          messages: [
            {
              role: "user",
              text: id === "pricing" ? "We settled on three price tiers." : "Two roles are open.",
              createdAt: 1
            }
          ]
        }) as never
    );
  }

  it("returns what the session search finds, in its order, with the passage that matched", async () => {
    const root = workspace("project-search");
    threeChats(root);
    const search = vi.fn<ProjectChatSearch>(async () => [
      { sessionId: "pricing", snippet: "We settled on\n three price tiers." },
      { sessionId: "active", snippet: "never offered" },
      { sessionId: "foreign", snippet: "not a chat of this project" }
    ]);

    const found = await searchProjectChats({
      workspaceRoot: root,
      currentSessionId: "active",
      query: "what did we decide about prices",
      search
    });

    expect(found).toEqual([
      {
        id: "pricing",
        title: "Chat pricing",
        updatedAt: 1,
        messageCount: 1,
        preview: "We settled on three price tiers."
      }
    ]);
    expect(search.mock.calls[0]?.[1].map((session) => session.id)).toEqual(["pricing", "hiring"]);
  });

  it("the tool searches through the session search and falls back to the phrase match when it fails", async () => {
    const root = workspace("project-tool");
    threeChats(root);
    const deps = { workspaceRoot: root, currentSessionId: "active" };

    const searched = JSON.parse(
      (await handleProjectChatTool(
        "list_project_chats",
        { query: "prices" },
        {
          ...deps,
          projectChats: projectChatHistory(async () => [
            { sessionId: "pricing", snippet: "three price tiers" }
          ])
        }
      ))!
    ) as { chats: Array<{ id: string }> };
    const failed = JSON.parse(
      (await handleProjectChatTool(
        "list_project_chats",
        { query: "roles are open" },
        {
          ...deps,
          projectChats: projectChatHistory(async () => {
            throw new Error("index unavailable");
          })
        }
      ))!
    ) as { chats: Array<{ id: string }> };

    expect(searched.chats.map((chat) => chat.id)).toEqual(["pricing"]);
    expect(failed.chats.map((chat) => chat.id)).toEqual(["hiring"]);
  });

  it("cuts a transcript and a preview on a character boundary", () => {
    const root = workspace("project-c");
    const text = "👨‍👩‍👧".repeat(2_000);
    mockedListSessions.mockReturnValue([
      { id: "s2", updatedAt: 1, messageCount: 1, workspaceRoot: root } as never
    ]);
    mockedLoadSession.mockReturnValue({
      id: "s2",
      createdAt: 1,
      updatedAt: 1,
      settings: {} as never,
      messages: [{ role: "user", text, createdAt: 1 }]
    } as never);
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|\u200D$/;
    const [summary] = listProjectChats({ workspaceRoot: root });
    expect(summary?.preview).not.toMatch(lone);
    const read = readProjectChat({
      workspaceRoot: root,
      sessionId: "s2",
      maxChars: 1_001
    });
    expect(read?.truncated).toBe(true);
    expect(read?.messages[0]?.text).not.toMatch(lone);
  });

  it("does not offer history tools on the general chat surface", async () => {
    const query = "what did we discuss in the previous chats?";
    const result = await prepareControllerTools({
      query,
      workspaceSummary: "[MOKUN_CHAT_MODE]",
      executeBuiltinTool: async () => "",
      taskEnabledMcpServers: new Set<string>(),
      resolveMcpUnavailableServers: () => []
    });

    expect(result.exposedToolNames).not.toContain("list_project_chats");
    expect(result.exposedToolNames).not.toContain("read_project_chat");
  });
});
