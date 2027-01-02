import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import type { ProjectArtifactEntry, ProjectArtifactsListing } from "../chat/chat-files.js";
import {
  GlobalSearchService,
  globalMatchScore,
  readGlobalSearchParams,
  type GlobalSearchDeps,
  type GlobalSearchProject
} from "./global-search.js";
import type { IpcServerDeps } from "../ipc/ipc-server-deps.js";
import { createIpcActionProcessors } from "../ipc/action-router.js";
import type { SessionMeta } from "../sessions/session-list-store.js";
import { SessionSearchService } from "../sessions/session-search.js";

const PROJECTS: GlobalSearchProject[] = [
  {
    id: "garden",
    name: "Garden Planner",
    workspaceRoot: "/p/garden",
    summary: "Beds, seeds and the watering plan",
    updatedAt: 1_700_000_000, // seconds, like the Swift index
    lastViewedAt: 1_700_000_500_000
  },
  { id: "taxes", name: "Steuererklärung", workspaceRoot: "/p/taxes", updatedAt: 1_600_000_000 },
  { id: "design", name: "Brand site", workspaceRoot: "/p/design", design: { outputType: "web" } }
];

const SESSIONS: SessionMeta[] = [
  {
    id: "s-tomato",
    title: "Tomato varieties",
    updatedAt: 3_000,
    messageCount: 4,
    workspaceRoot: "/p/garden"
  },
  {
    id: "s-receipts",
    title: "Belege sortieren",
    updatedAt: 2_000,
    messageCount: 2,
    workspaceRoot: "/p/taxes"
  },
  {
    id: "s-old",
    title: "Old garden notes",
    updatedAt: 1_000,
    messageCount: 3,
    workspaceRoot: "/p/garden",
    archivedAt: 5
  },
  { id: "s-empty", title: "Empty", updatedAt: 9_000, messageCount: 0, workspaceRoot: "/p/garden" },
  {
    id: "s-repo",
    title: "Fix the parser",
    updatedAt: 4_000,
    messageCount: 5,
    workspaceRoot: "/code/repo"
  },
  {
    id: "s-other",
    title: "Other repo",
    updatedAt: 5_000,
    messageCount: 5,
    workspaceRoot: "/code/other"
  }
];

function artifact(
  partial: Partial<ProjectArtifactEntry> & { path: string; projectId: string }
): ProjectArtifactEntry {
  return {
    area: "session",
    absolutePath: `/abs/${partial.projectId}/${partial.path}`,
    size: 10,
    modifiedAt: 100,
    ...partial
  };
}

const ARTIFACTS: ProjectArtifactsListing = {
  entries: [
    artifact({
      path: "artifacts/plan/watering-plan.html",
      projectId: "garden",
      sessionId: "s-tomato",
      modifiedAt: 300,
      specKind: "dashboard"
    }),
    artifact({
      path: "artifacts/summary/Übersicht.xlsx",
      projectId: "taxes",
      sessionId: "s-receipts",
      modifiedAt: 200
    }),
    artifact({
      path: "library/seeds/seed-list.pdf",
      area: "library",
      projectId: "garden",
      modifiedAt: 100
    })
  ],
  truncated: false
};

function service(overrides: Partial<GlobalSearchDeps> = {}, withListing = true) {
  const deps: GlobalSearchDeps = {
    listProjects: vi.fn(() => PROJECTS),
    listSessions: vi.fn(() => SESSIONS),
    searchSessions: vi.fn(async () => []),
    servedWorkspaceRoot: () => null,
    canonicalRoot: (root) => root,
    ...(withListing ? { listArtifacts: vi.fn(() => ARTIFACTS) } : {}),
    ...overrides
  };
  return { deps, search: new GlobalSearchService(deps) };
}

describe("files of the served code workspace", () => {
  const files = [
    "README.md",
    "src/expression/types/color.ts",
    "src/expression/types/color_spaces.ts",
    "src/validate/validate_color.ts",
    "docs/Übersicht.md"
  ];
  const list = vi.fn(async () => ({ root: "/code/repo", files, truncated: false }));
  const code = () => service({ servedWorkspaceRoot: () => "/code/repo", listWorkspaceFiles: list });

  it("finds them by name first, then by path, with the folder and the matched spans", async () => {
    const { search } = code();
    const named = await search.search({ query: "color.ts", workspaceFiles: true });
    expect(named.artifacts.map((hit) => hit.path)).toEqual([
      "src/expression/types/color.ts",
      "src/validate/validate_color.ts"
    ]);
    expect(named.artifacts[0]).toMatchObject({
      area: "workspace",
      absolutePath: "/code/repo/src/expression/types/color.ts",
      title: "color.ts",
      subtitle: "src/expression/types",
      projectName: "repo",
      titleRanges: [[0, 8]]
    });
    expect(named.totals?.artifact).toBe(2);

    const byFolder = await search.search({ query: "expression", workspaceFiles: true });
    expect(byFolder.artifacts.map((hit) => hit.title)).toEqual(["color.ts", "color_spaces.ts"]);
    const folded = await search.search({ query: "docs ubersicht", workspaceFiles: true });
    expect(folded.artifacts.map((hit) => hit.path)).toEqual(["docs/Übersicht.md"]);
  });

  it("lists them without a query in the files tab only, and offers that tab", async () => {
    const { search } = code();
    const all = await search.search({ workspaceFiles: true, scope: "workspace" });
    expect(all.artifacts).toEqual([]);
    expect(all.inventory?.kinds).toContain("artifact");
    const tab = await search.search({
      workspaceFiles: true,
      scope: "workspace",
      kinds: ["artifact"]
    });
    expect(tab.artifacts.map((hit) => hit.path)).toEqual([...files].sort());
    expect(tab.artifacts[0]?.projectName).toBeUndefined();
  });

  it("answers a client that cannot open them, and the archive, without them", async () => {
    const { search } = code();
    list.mockClear();
    expect((await search.search({ query: "color" })).artifacts).toEqual([]);
    const archived = await search.search({
      query: "color",
      workspaceFiles: true,
      scope: "archived"
    });
    expect(archived.artifacts).toEqual([]);
    expect(list).not.toHaveBeenCalled();
    expect(readGlobalSearchParams({ workspaceFiles: true }).workspaceFiles).toBe(true);
  });
});

describe("globalMatchScore", () => {
  it("ranks whole, prefix, word prefix, substring and per-word matches", () => {
    expect(globalMatchScore("garden planner", "Garden Planner")).toBe(1);
    expect(globalMatchScore("gard", "Garden Planner")).toBe(0.9);
    expect(globalMatchScore("plan", "Garden Planner")).toBe(0.8);
    expect(globalMatchScore("lanner", "Garden Planner")).toBe(0.65);
    expect(globalMatchScore("planner garden", "Garden Planner")).toBe(0.5);
    expect(globalMatchScore("orchard", "Garden Planner")).toBe(0);
  });

  it("matches in any script, case- and Latin-accent-insensitively", () => {
    expect(globalMatchScore("steuererklarung", "Steuererklärung")).toBe(1);
    expect(globalMatchScore("UBERSICHT", "Übersicht.xlsx")).toBe(0.9);
    expect(globalMatchScore("認証", "ユーザー認証フロー")).toBeGreaterThan(0);
    expect(globalMatchScore("", "anything")).toBe(0);
  });
});

describe("GlobalSearchService", () => {
  it("lists recent chats, projects and artifacts for an empty query", async () => {
    const { search } = service();
    const result = await search.search({ query: "" });

    // Newest first; empty and archived chats and other workspaces' chats stay out.
    expect(result.chats.map((hit) => hit.id)).toEqual(["s-tomato", "s-receipts"]);
    expect(result.chats[0]).toMatchObject({
      kind: "chat",
      sessionId: "s-tomato",
      projectId: "garden",
      projectName: "Garden Planner",
      matchType: "recent"
    });
    expect(result.projects.map((hit) => hit.id)).toEqual(["garden", "taxes", "design"]);
    expect(result.projects[0]).toMatchObject({ chatCount: 2, modifiedAt: 1_700_000_500_000 });
    expect(result.projects[2]?.design).toBe(true);
    expect(result.artifacts.map((hit) => hit.title)).toEqual([
      "watering-plan.html",
      "Übersicht.xlsx",
      "seed-list.pdf"
    ]);
    expect(result.artifacts[0]).toMatchObject({
      kind: "artifact",
      id: "/abs/garden/artifacts/plan/watering-plan.html",
      sessionId: "s-tomato",
      sessionTitle: "Tomato varieties",
      subtitle: "Tomato varieties",
      specKind: "dashboard",
      area: "session"
    });
  });

  it("ranks title matches above transcript passages and keeps the passage as subtitle", async () => {
    const searchSessions = vi.fn<GlobalSearchDeps["searchSessions"]>(async () => [
      {
        sessionId: "s-receipts",
        title: "Belege sortieren",
        snippet: "the tomato receipts",
        messageId: "m-7",
        score: 0.3,
        matchType: "lexical" as const
      },
      {
        sessionId: "s-tomato",
        title: "Tomato varieties",
        snippet: "Tomato varieties",
        score: 0.3,
        matchType: "lexical" as const
      }
    ]);
    const { search } = service({ searchSessions });
    const result = await search.search({ query: "tomato" });

    expect(result.chats.map((hit) => [hit.id, hit.matchType])).toEqual([
      ["s-tomato", "title"],
      ["s-receipts", "lexical"]
    ]);
    expect(result.chats[1]?.subtitle).toBe("the tomato receipts");
    expect(result.chats.map((hit) => hit.messageId)).toEqual([undefined, "m-7"]);
    // The transcript search sees every searchable chat, not just one project's.
    const passed = searchSessions.mock.calls[0]?.[2] ?? [];
    expect(passed.map((session) => session.id).sort()).toEqual(["s-old", "s-receipts", "s-tomato"]);
  });

  it("finds archived chats by query and the served code workspace's chats", async () => {
    const { search } = service({ servedWorkspaceRoot: () => "/code/repo" });
    const notes = await search.search({ query: "garden notes" });
    expect(notes.chats.map((hit) => [hit.id, hit.archived])).toEqual([["s-old", true]]);

    const repo = await search.search({ query: "parser" });
    expect(repo.chats).toHaveLength(1);
    expect(repo.chats[0]).toMatchObject({ id: "s-repo", projectName: "repo" });
    expect(repo.chats[0]?.projectId).toBeUndefined();
  });

  it("matches projects by name before summary and artifacts by file, chat and project", async () => {
    const { search } = service();
    const water = await search.search({ query: "watering" });
    expect(water.projects.map((hit) => [hit.id, hit.score])).toEqual([["garden", 0.4]]);
    expect(water.artifacts.map((hit) => hit.title)).toEqual(["watering-plan.html"]);

    const umlaut = await search.search({ query: "ubersicht" });
    expect(umlaut.artifacts.map((hit) => hit.title)).toEqual(["Übersicht.xlsx"]);

    const byChat = await search.search({ query: "belege" });
    expect(byChat.artifacts.map((hit) => hit.title)).toEqual(["Übersicht.xlsx"]);
  });

  it("caps each group at the limit", async () => {
    const { search } = service();
    const result = await search.search({ query: "", limit: 1 });
    expect([result.chats.length, result.projects.length, result.artifacts.length]).toEqual([
      1, 1, 1
    ]);
  });

  it("reuses its listing across keystrokes until a fresh one is asked for", async () => {
    const { deps, search } = service();
    await search.search({ query: "g", fresh: true });
    await search.search({ query: "ga" });
    await search.search({ query: "gar" });
    expect(deps.listSessions).toHaveBeenCalledTimes(1);
    expect(deps.listArtifacts).toHaveBeenCalledTimes(1);

    await search.search({ query: "", fresh: true });
    expect(deps.listSessions).toHaveBeenCalledTimes(2);
    expect(deps.listProjects).toHaveBeenCalledTimes(2);
    expect(deps.listArtifacts).toHaveBeenCalledTimes(2);
  });

  it("reads artifacts from every project's folders through the chat-files listing", async () => {
    const root = makeTempDirSync("global-search-");
    const projectRoot = path.join(root, "garden");
    const page = path.join(projectRoot, "chats", "s-tomato", "artifacts", "plan", "beet-map.html");
    fs.mkdirSync(path.dirname(page), { recursive: true });
    fs.writeFileSync(page, "<html></html>");
    const { search } = service(
      { listProjects: () => [{ id: "garden", name: "Garden", workspaceRoot: projectRoot }] },
      false
    );
    const result = await search.search({ query: "beet" });
    expect(result.artifacts.map((hit) => [hit.title, hit.path, hit.sessionId])).toEqual([
      ["beet-map.html", "artifacts/plan/beet-map.html", "s-tomato"]
    ]);
  });
});

describe("GlobalSearchService scope and kinds", () => {
  const ARCHIVED: SessionMeta[] = [
    ...SESSIONS,
    {
      id: "s-shelved",
      title: "Shelved tax notes",
      updatedAt: 500,
      messageCount: 2,
      workspaceRoot: "/p/taxes",
      archivedAt: 9_000_000_000_000
    },
    {
      id: "s-repo-old",
      title: "Old parser notes",
      updatedAt: 400,
      messageCount: 2,
      workspaceRoot: "/code/repo",
      archivedAt: 8_000_000_000_000
    }
  ];

  it("workspace scope lists the served code workspace's chats and no projects or artifacts", async () => {
    const { search } = service({
      listSessions: () => ARCHIVED,
      servedWorkspaceRoot: () => "/code/repo"
    });
    const recent = await search.search({ query: "", scope: "workspace" });
    expect(recent.chats.map((hit) => hit.id)).toEqual(["s-repo"]);
    expect(recent.projects).toEqual([]);
    expect(recent.artifacts).toEqual([]);

    const found = await search.search({ query: "parser", scope: "workspace" });
    expect(found.chats.map((hit) => hit.id)).toEqual(["s-repo", "s-repo-old"]);
  });

  it("workspace scope on a served chat project keeps only that project's chats and artifacts", async () => {
    const { search, deps } = service({
      listSessions: () => ARCHIVED,
      servedWorkspaceRoot: () => "/p/garden",
      listArtifacts: vi.fn((sources) => ({
        entries: ARTIFACTS.entries.filter((entry) =>
          sources.some((source: { projectId: string }) => source.projectId === entry.projectId)
        ),
        truncated: false
      }))
    });
    const result = await search.search({ query: "", scope: "workspace" });
    expect(result.chats.map((hit) => hit.id)).toEqual(["s-tomato"]);
    expect(result.projects).toEqual([]);
    expect(result.artifacts.map((hit) => hit.projectId)).toEqual(["garden", "garden"]);
    expect(vi.mocked(deps.listArtifacts!).mock.calls[0]?.[0]).toEqual([
      { projectId: "garden", projectRoot: "/p/garden" }
    ]);
  });

  it("workspace scope without a served root has no chats and no artifacts", async () => {
    const { search } = service({ listSessions: () => ARCHIVED });
    const result = await search.search({ query: "", scope: "workspace" });
    expect(result).toMatchObject({ chats: [], projects: [], artifacts: [] });
  });

  it("workspace scope with a code workspace that is no chat project has no artifacts", async () => {
    const { search } = service({ servedWorkspaceRoot: () => "/code/repo" });
    const result = await search.search({ query: "", scope: "workspace" });
    expect(result.artifacts).toEqual([]);
  });

  it("archived scope lists the whole archive newest first, across projects", async () => {
    const { search } = service({
      listSessions: () => ARCHIVED,
      servedWorkspaceRoot: () => "/code/repo"
    });
    const result = await search.search({ query: "", scope: "archived", limit: 2 });
    expect(result.chats.map((hit) => hit.id)).toEqual(["s-shelved", "s-repo-old"]);
    expect(result.chats[0]).toMatchObject({
      archived: true,
      archivedAt: 9_000_000_000_000,
      matchType: "recent"
    });
    expect(result.projects).toEqual([]);
    expect(result.artifacts).toEqual([]);

    const all = await search.search({ query: "", scope: "archived" });
    expect(all.chats.map((hit) => hit.id)).toEqual(["s-shelved", "s-repo-old", "s-old"]);
    expect(all.chats[2]?.archivedAt).toBe(5000); // seconds are normalised to ms
  });

  it("archived scope restricts a query, and the transcript search, to archived chats", async () => {
    const searchSessions = vi.fn<GlobalSearchDeps["searchSessions"]>(async () => [
      {
        sessionId: "s-tomato",
        title: "Tomato varieties",
        snippet: "notes on tomatoes",
        score: 0.9,
        matchType: "semantic" as const
      },
      {
        sessionId: "s-shelved",
        title: "Shelved tax notes",
        snippet: "tax notes",
        score: 0.4,
        matchType: "semantic" as const
      }
    ]);
    const { search } = service({ listSessions: () => ARCHIVED, searchSessions });
    const result = await search.search({ query: "notes", scope: "archived" });
    expect(result.chats.map((hit) => [hit.id, hit.matchType])).toEqual([
      ["s-old", "title"],
      ["s-shelved", "title"]
    ]);
    const passed = searchSessions.mock.calls[0]?.[2] ?? [];
    expect(passed.map((session) => session.id).sort()).toEqual(["s-old", "s-shelved"]);
  });

  it("does no transcript search or hits for a kind that is not requested", async () => {
    const { search, deps } = service();
    const chatsOnly = await search.search({ query: "tomato", kinds: ["chat"] });
    expect(chatsOnly.projects).toEqual([]);
    expect(chatsOnly.artifacts).toEqual([]);
    expect(deps.listArtifacts).toHaveBeenCalledTimes(1);
    expect(deps.searchSessions).toHaveBeenCalledTimes(1);

    const artifactsOnly = await search.search({ query: "watering", kinds: ["artifact"] });
    expect(artifactsOnly.chats).toEqual([]);
    expect(artifactsOnly.projects).toEqual([]);
    expect(artifactsOnly.artifacts.map((hit) => hit.title)).toEqual(["watering-plan.html"]);
    expect(deps.searchSessions).toHaveBeenCalledTimes(1);
    expect(deps.listArtifacts).toHaveBeenCalledTimes(1);

    const projectsOnly = await search.search({ query: "garden", kinds: ["project"] });
    expect(projectsOnly.projects.map((hit) => hit.id)).toEqual(["garden"]);
    expect(projectsOnly.chats).toEqual([]);
    expect(deps.searchSessions).toHaveBeenCalledTimes(1);
    expect(deps.listArtifacts).toHaveBeenCalledTimes(1);
  });
});

describe("GlobalSearchService inventory", () => {
  const CHAT_SPACE: GlobalSearchProject = {
    id: "chat-space",
    name: "Mokun Chat",
    workspaceRoot: "/p/chat",
    isSharedChatSpace: true
  };
  const chat = (id: string, root: string, archivedAt?: number): SessionMeta => ({
    id,
    title: id,
    updatedAt: 1,
    messageCount: 2,
    workspaceRoot: root,
    ...(archivedAt !== undefined ? { archivedAt } : {})
  });
  const inventoryOf = async (
    overrides: Partial<GlobalSearchDeps>,
    params: Parameters<GlobalSearchService["search"]>[0] = {}
  ) => (await service(overrides).search.search(params)).inventory;
  const none = { entries: [], truncated: false };

  it("a fresh user with only the chat space is offered one scope, chats and no projects", async () => {
    const inventory = await inventoryOf({
      listProjects: () => [CHAT_SPACE],
      listSessions: () => [chat("c1", "/p/chat")],
      servedWorkspaceRoot: () => "/p/chat",
      listArtifacts: () => none
    });
    expect(inventory).toEqual({ scopes: ["workspace"], kinds: ["chat"] });
  });

  it("projects without an archive offer everywhere and the workspace, never the archive", async () => {
    const inventory = await inventoryOf({
      listProjects: () => [CHAT_SPACE, ...PROJECTS],
      listSessions: () => [chat("c1", "/p/chat"), chat("c2", "/p/garden")],
      servedWorkspaceRoot: () => "/p/chat"
    });
    expect(inventory).toEqual({
      scopes: ["all", "workspace"],
      kinds: ["chat", "project", "artifact"]
    });
  });

  it("offers the archive once an archived chat exists, whatever the scope searched", async () => {
    const listSessions = () => [chat("c1", "/p/garden"), chat("c2", "/p/garden", 5)];
    const params = { listProjects: () => PROJECTS, listSessions };
    for (const scope of ["all", "archived"] as const) {
      expect((await inventoryOf(params, { scope }))?.scopes).toEqual(["all", "archived"]);
    }
  });

  it("without a served workspace everywhere is the base scope", async () => {
    const inventory = await inventoryOf({
      listProjects: () => [CHAT_SPACE],
      listSessions: () => [chat("c1", "/p/chat")],
      listArtifacts: () => none
    });
    expect(inventory).toEqual({ scopes: ["all"], kinds: ["chat"] });
  });

  it("a served code workspace beside the chat space still has something outside it", async () => {
    const inventory = await inventoryOf({
      listProjects: () => [CHAT_SPACE],
      listSessions: () => [chat("c1", "/p/chat"), chat("c2", "/code/repo")],
      servedWorkspaceRoot: () => "/code/repo",
      listArtifacts: () => none
    });
    expect(inventory?.scopes).toEqual(["all", "workspace"]);
    expect(inventory?.kinds).toEqual(["chat"]);
  });

  it("kinds follow the scope searched and do not change with the query", async () => {
    const { search } = service({
      listSessions: () => [chat("c1", "/p/garden"), chat("c2", "/p/taxes", 5)],
      servedWorkspaceRoot: () => "/p/garden"
    });
    const open = (await search.search({ query: "" })).inventory;
    expect((await search.search({ query: "zzz-nothing" })).inventory).toEqual(open);
    expect((await search.search({ query: "tax", kinds: ["chat"] })).inventory).toEqual(open);
    expect((await search.search({ query: "", scope: "archived" })).inventory?.kinds).toEqual([
      "chat"
    ]);
    expect((await search.search({ query: "", scope: "workspace" })).inventory?.kinds).toEqual([
      "chat",
      "artifact"
    ]);
  });

  it("offers no artifact kind when nothing was ever made", async () => {
    const inventory = await inventoryOf({ listArtifacts: () => none });
    expect(inventory?.kinds).toEqual(["chat", "project"]);
  });
});

describe("readGlobalSearchParams", () => {
  it("drops unknown scope and kinds and falls back to everything", () => {
    expect(readGlobalSearchParams({ query: "x", scope: "everywhere", kinds: ["file", 3] })).toEqual(
      {
        query: "x"
      }
    );
    expect(readGlobalSearchParams({ scope: "all", kinds: [] })).toEqual({ query: "" });
    expect(readGlobalSearchParams({ scope: "archived", kinds: "chat" })).toEqual({
      query: "",
      scope: "archived"
    });
    expect(
      readGlobalSearchParams({ scope: "workspace", kinds: ["artifact", "bogus", "chat", "chat"] })
    ).toEqual({ query: "", scope: "workspace", kinds: ["chat", "artifact"] });
  });
});

describe("SessionSearchService with an explicit session set", () => {
  it("searches the given sessions diacritic-insensitively and reads each transcript once", async () => {
    const loadSession = vi.fn((id: string) => ({
      messages: [
        { role: "user", text: id === "a" ? "Wir planen das Café im Mai." : "Nothing here" }
      ]
    }));
    const sessions = new SessionSearchService({
      listSessions: () => [],
      loadSession,
      embed: async () => null
    });
    const set = [
      { id: "a", title: "Ideas", messageCount: 1 },
      { id: "b", title: "Other", messageCount: 1 }
    ];
    const first = await sessions.search("cafe", 10, { sessions: set });
    await sessions.search("café im", 10, { sessions: set });
    expect(first.map((hit) => [hit.sessionId, hit.snippet])).toEqual([
      ["a", "Wir planen das Café im Mai."]
    ]);
    expect(loadSession).toHaveBeenCalledTimes(2); // once per chat, not per query
  });
});

describe("searchEverything IPC", () => {
  async function call(deps: Partial<IpcServerDeps>, params: unknown) {
    const processors = createIpcActionProcessors({
      deps: deps as IpcServerDeps,
      broadcastSessionListUpdated: () => {},
      broadcastState: () => {}
    } as unknown as Parameters<typeof createIpcActionProcessors>[0]);
    for (const processor of processors) {
      const action = await processor.handle(
        "searchEverything",
        params,
        new AbortController().signal
      );
      if (action.handled) return action.result;
    }
    throw new Error("unhandled");
  }

  it("passes lenient params to the wired search and answers empty groups without it", async () => {
    const searchEverything = vi.fn(async () => ({
      query: "x",
      chats: [],
      projects: [],
      artifacts: []
    }));
    await call({ searchEverything }, { query: "x", limit: 3, fresh: true, extra: 1 });
    expect(searchEverything).toHaveBeenCalledWith({ query: "x", limit: 3, fresh: true });

    await call({ searchEverything }, { query: "y", scope: "archived", kinds: ["chat", "nope"] });
    expect(searchEverything).toHaveBeenLastCalledWith({
      query: "y",
      scope: "archived",
      kinds: ["chat"]
    });

    await expect(call({}, { query: 42 })).resolves.toEqual({
      query: "",
      chats: [],
      projects: [],
      artifacts: []
    });
  });
});

describe("GlobalSearchService match ranges, totals and previews", () => {
  it("attaches title and passage ranges to literal chat hits only", async () => {
    const searchSessions = vi.fn<GlobalSearchDeps["searchSessions"]>(async () => [
      {
        sessionId: "s-tomato",
        title: "Tomato varieties",
        snippet: "which tomato grows best",
        score: 0.8,
        matchType: "semantic" as const
      },
      {
        sessionId: "s-receipts",
        title: "Belege sortieren",
        snippet: "Die Übersicht der Belege",
        score: 0.3,
        matchType: "lexical" as const
      }
    ]);
    const { search } = service({ searchSessions });

    const tomato = await search.search({ query: "tomato" });
    // The title hit picks up a semantic passage: highlighted title, plain passage.
    expect(tomato.chats[0]).toMatchObject({ id: "s-tomato", titleRanges: [[0, 6]] });
    expect(tomato.chats[0]?.subtitleRanges).toBeUndefined();

    const german = await search.search({ query: "ubersicht" });
    const receipts = german.chats.find((hit) => hit.id === "s-receipts");
    expect(receipts).toMatchObject({ subtitleRanges: [[4, 13]] });
    expect(receipts?.titleRanges).toBeUndefined();
  });

  it("marks project names, summaries and artifact file names", async () => {
    const { search } = service();
    const result = await search.search({ query: "plan" });
    const garden = result.projects.find((hit) => hit.id === "garden");
    expect(garden?.titleRanges).toEqual([[7, 11]]);
    expect(garden?.subtitleRanges).toEqual([[29, 33]]);
    const file = result.artifacts.find((hit) => hit.title === "watering-plan.html");
    expect(file?.titleRanges).toEqual([[9, 13]]);

    const recent = await search.search({ query: "" });
    expect(recent.projects.every((hit) => hit.titleRanges === undefined)).toBe(true);
  });

  it("counts every match per requested group, before the limit", async () => {
    const { search } = service();
    const recent = await search.search({ query: "", limit: 1 });
    expect(recent.chats).toHaveLength(1);
    expect(recent.totals).toEqual({ chat: 2, project: 3, artifact: 3 });
    expect(recent.totalsAtLeast).toBeUndefined();

    const only = await search.search({ query: "", kinds: ["project"], limit: 2 });
    expect(only.projects).toHaveLength(2);
    expect(only.totals).toEqual({ project: 3 });

    const archive = await search.search({ query: "", scope: "archived" });
    expect(archive.totals).toEqual({ chat: 1, project: 0, artifact: 0 });
  });

  it("searches transcripts at the maximum limit and flags a saturated chat total", async () => {
    const many: SessionMeta[] = Array.from({ length: 60 }, (_, i) => ({
      id: `c${i}`,
      title: `Pilz Rezept ${i}`,
      updatedAt: 1_000 + i,
      messageCount: 2,
      workspaceRoot: "/p/garden"
    }));
    const searchSessions = vi.fn<GlobalSearchDeps["searchSessions"]>(async () => []);
    const { search } = service({ listSessions: () => many, searchSessions });
    const result = await search.search({ query: "pilz", limit: 5 });

    expect(searchSessions.mock.calls[0]?.[1]).toBe(50);
    expect(result.chats).toHaveLength(5);
    expect(result.totals?.chat).toBe(60);
    expect(result.totalsAtLeast).toContain("chat");
  });

  it("flags artifacts as a lower bound when the walk was truncated", async () => {
    const listArtifacts = vi.fn(() => ({ ...ARTIFACTS, truncated: true }));
    const { search } = service({ listArtifacts });
    const result = await search.search({ query: "" });
    expect(result.totalsAtLeast).toEqual(["artifact"]);
  });

  it("previews only the returned recent chats", async () => {
    const previewChat = vi.fn((session: { id: string }) => `last of ${session.id}`);
    const { search } = service({ previewChat });
    const result = await search.search({ query: "", kinds: ["chat"], limit: 1 });
    expect(result.chats[0]?.subtitle).toBe("last of s-tomato");
    expect(previewChat).toHaveBeenCalledTimes(1);

    previewChat.mockClear();
    await search.search({ query: "tomato", kinds: ["chat"] });
    expect(previewChat).not.toHaveBeenCalled();
  });
});

describe("SessionSearchService.previewOf", () => {
  function sessions(messages: Array<{ role: string; text: string }>) {
    return new SessionSearchService({
      listSessions: () => [],
      loadSession: (id) => (id === "a" ? { messages } : null),
      embed: async () => null
    });
  }
  const session = { id: "a", messageCount: 3 };

  it("takes the last assistant message as plain, collapsed text", () => {
    const preview = sessions([
      { role: "user", text: "Wie sieht der Plan aus?" },
      { role: "assistant", text: "Erster Entwurf" },
      { role: "assistant", text: "## Plan für **Äpfel**\n\n- säen   im März\n- ernten" }
    ]).previewOf(session);
    expect(preview).toContain("Plan für Äpfel");
    expect(preview).not.toMatch(/[*#\n]/u);
  });

  it("falls back to the last user message, and to empty when unreadable", () => {
    expect(sessions([{ role: "user", text: "  りんごの   育て方  " }]).previewOf(session)).toBe(
      "りんごの 育て方"
    );
    expect(sessions([]).previewOf({ id: "missing", messageCount: 1 })).toBe("");
  });

  it("cuts long text on a grapheme boundary", () => {
    const text = "👩‍🌾".repeat(200);
    const preview = sessions([{ role: "assistant", text }]).previewOf(session);
    expect(preview.length).toBeLessThanOrEqual(140);
    expect(preview.length).toBeGreaterThan(100);
    expect(text.startsWith(preview)).toBe(true);
    expect(preview.endsWith("👩‍🌾") || preview.endsWith("👩\u200d🌾")).toBe(true);
  });
});
