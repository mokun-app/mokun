import { describe, expect, it } from "vitest";
import {
  availableScopes,
  canRestore,
  cycleScope,
  matchingCommands,
  paletteOpenPlan,
  readSearchResult,
  searchParams,
  type SearchHit
} from "./search-palette-model.js";

const chat: SearchHit = {
  kind: "chat",
  id: "s1",
  title: "Tomato varieties",
  subtitle: "",
  modifiedAt: new Date(2026, 9, 10, 9).getTime(),
  projectId: "garden",
  projectName: "Garden",
  sessionId: "s1"
};
const project: SearchHit = {
  kind: "project",
  id: "garden",
  title: "Garden",
  subtitle: "",
  modifiedAt: 0,
  projectId: "garden",
  chatCount: 3,
  icon: "plant"
};
const artifact: SearchHit = {
  kind: "artifact",
  id: "/p/garden/chats/s1/artifacts/plan/plan.html",
  title: "plan.html",
  subtitle: "Tomato varieties",
  modifiedAt: new Date(2026, 9, 9, 9).getTime(),
  projectId: "garden",
  projectName: "Garden",
  sessionId: "s1",
  sessionTitle: "Tomato varieties",
  path: "artifacts/plan/plan.html",
  area: "session",
  absolutePath: "/p/garden/chats/s1/artifacts/plan/plan.html"
};

describe("search palette model", () => {
  it("reads the runtime answer leniently and drops malformed hits", () => {
    const read = readSearchResult({
      query: "to",
      chats: [{ ...chat, extra: 1 }, { kind: "chat" }, { ...project }],
      projects: [project],
      artifacts: [artifact, { ...artifact, path: undefined }]
    });
    expect(read?.chats.map((hit) => hit.id)).toEqual(["s1"]);
    expect(read?.projects).toHaveLength(1);
    expect(read?.artifacts.map((hit) => hit.path)).toEqual(["artifacts/plan/plan.html"]);
    expect(readSearchResult("nope")).toBeNull();
  });

  it("offers commands only when the query names one, in catalog order", () => {
    expect(matchingCommands("", true)).toEqual([]);
    expect(matchingCommands("new", true).map((command) => command.id)).toEqual([
      "new-chat",
      "new-incognito-chat",
      "new-project"
    ]);
    expect(matchingCommands("new", false).map((command) => command.id)).toEqual([
      "new-chat",
      "new-project"
    ]);
    expect(matchingCommands("PROJ", true).map((command) => command.id)).toEqual([
      "new-project",
      "project-settings"
    ]);
    expect(matchingCommands("tomato", true)).toEqual([]);
    expect(matchingCommands("Onboard", true).map((command) => command.id)).toEqual(["onboarding"]);
  });

  it("offers the Automations command, placed after Library", () => {
    expect(matchingCommands("automations", true).map((command) => command.id)).toEqual(["agents"]);
    const ids = matchingCommands("a", true).map((command) => command.id);
    expect(ids.indexOf("agents")).toBe(ids.indexOf("library") + 1);
  });

  it("offers Restore on archived chats only", () => {
    expect(canRestore({ ...chat, archived: true })).toBe(true);
    expect(canRestore(chat)).toBe(false);
    expect(canRestore({ ...artifact, archived: true })).toBe(false);
  });

  it("reads matched ranges and drops ones that are not sorted, whole and disjoint", () => {
    const read = readSearchResult({
      chats: [
        {
          ...chat,
          titleRanges: [[0, 6]],
          subtitleRanges: [
            [2, 4],
            [4, 9]
          ]
        },
        {
          ...chat,
          id: "s2",
          titleRanges: [
            [3, 5],
            [4, 8]
          ],
          subtitleRanges: [[5, 5]]
        },
        { ...chat, id: "s3", titleRanges: "no", subtitleRanges: [[0.5, 2]] }
      ]
    });
    expect(read?.chats[0]?.titleRanges).toEqual([[0, 6]]);
    expect(read?.chats[0]?.subtitleRanges).toEqual([
      [2, 4],
      [4, 9]
    ]);
    expect(read?.chats[1]?.titleRanges).toBeUndefined();
    expect(read?.chats[1]?.subtitleRanges).toBeUndefined();
    expect(read?.chats[2]?.titleRanges).toBeUndefined();
    expect(read?.chats[2]?.subtitleRanges).toBeUndefined();
  });

  it("reads the group totals and which of them are lower bounds", () => {
    const read = readSearchResult({
      chats: [],
      totals: { chat: 50, project: 3, artifact: "x" },
      totalsAtLeast: ["chat", "project", "artifact"]
    });
    expect(read?.totals).toEqual({ chat: 50, project: 3 });
    expect(read?.totalsAtLeast).toEqual(["chat", "artifact"]);
    // An older runtime sends neither.
    const old = readSearchResult({ chats: [] });
    expect(old?.totals).toBeUndefined();
    expect(old?.totalsAtLeast).toBeUndefined();
  });

  it("opens chats in place or through their project, artifacts like the Library", () => {
    const here = { activeProjectId: "garden", displayedSessionId: "s1" };
    const elsewhere = { activeProjectId: "taxes", displayedSessionId: "t1" };
    expect(paletteOpenPlan(chat, here)).toEqual({ kind: "chat", sessionId: "s1" });
    expect(paletteOpenPlan(chat, elsewhere)).toEqual({
      kind: "project-chat",
      sessionId: "s1",
      projectId: "garden"
    });
    // A chat of the code workspace the runtime serves has no project.
    const { projectId: _project, ...codeChat } = chat;
    expect(paletteOpenPlan(codeChat, elsewhere)).toEqual({
      kind: "chat",
      sessionId: "s1"
    });
    expect(paletteOpenPlan(project, here)).toEqual({ kind: "project", projectId: "garden" });

    const inPlace = paletteOpenPlan(artifact, here);
    expect(inPlace.kind === "artifact" && inPlace.plan).toEqual({ kind: "canvas" });
    const viaChat = paletteOpenPlan(artifact, elsewhere);
    expect(viaChat.kind === "artifact" && viaChat.plan).toEqual({
      kind: "chat",
      sessionId: "s1",
      projectId: "garden"
    });
    const binary = paletteOpenPlan({ ...artifact, path: "artifacts/a.zip", title: "a.zip" }, here);
    expect(binary.kind === "artifact" && binary.plan).toEqual({ kind: "system" });
  });

  it("offers Skills and Connectors after Automations, then the Archive", () => {
    expect(matchingCommands("archive", true).map((command) => command.id)).toEqual(["archive"]);
    const ids = matchingCommands("i", true).map((command) => command.id);
    expect(ids.slice(ids.indexOf("agents"), ids.indexOf("archive") + 1)).toEqual([
      "agents",
      "skills",
      "connectors",
      "archive"
    ]);
    expect(matchingCommands("mcp", true).map((command) => command.id)).toEqual(["connectors"]);
    expect(matchingCommands("scripts", true).map((command) => command.id)).toEqual(["skills"]);
  });

  it("reads the archive date and why a chat matched", () => {
    const read = readSearchResult({
      query: "",
      chats: [{ ...chat, archived: true, archivedAt: 1234, matchType: "semantic" }],
      projects: [],
      artifacts: []
    });
    expect(read?.chats[0]).toMatchObject({
      archived: true,
      archivedAt: 1234,
      matchType: "semantic"
    });
    const odd = readSearchResult({ chats: [{ ...chat, archivedAt: "x", matchType: "fuzzy" }] });
    expect(odd?.chats[0]?.archivedAt).toBeUndefined();
    expect(odd?.chats[0]?.matchType).toBeUndefined();
  });

  it("writes the searchEverything params for a scope, a kind and the opening request", () => {
    expect(searchParams({ query: "tom", scope: "all", kind: "all" })).toEqual({
      query: "tom",
      scope: "all",
      workspaceFiles: true
    });
    expect(searchParams({ query: "", scope: "archived", kind: "chat", fresh: true })).toEqual({
      query: "",
      scope: "archived",
      workspaceFiles: true,
      kinds: ["chat"],
      limit: 50,
      fresh: true
    });
    expect(searchParams({ query: "x", scope: "workspace", kind: "artifact" })).toEqual({
      query: "x",
      scope: "workspace",
      workspaceFiles: true,
      kinds: ["artifact"],
      limit: 50
    });
  });

  it("reads a project file without a chat project and opens it in the editor", () => {
    const wire = {
      kind: "artifact",
      id: "/code/repo/src/color.ts",
      title: "color.ts",
      subtitle: "src",
      path: "src/color.ts",
      area: "workspace",
      absolutePath: "/code/repo/src/color.ts"
    };
    const read = readSearchResult({ query: "color", chats: [], projects: [], artifacts: [wire] });
    const [hit] = read?.artifacts ?? [];
    expect(hit).toMatchObject({ area: "workspace", path: "src/color.ts" });
    const context = { activeProjectId: null, displayedSessionId: null };
    expect(hit && paletteOpenPlan(hit, context)).toEqual({ kind: "file", path: "src/color.ts" });
    const { area: _area, ...delivered } = wire;
    const other = { query: "color", chats: [], projects: [], artifacts: [delivered] };
    expect(readSearchResult(other)?.artifacts).toEqual([]);
  });

  it("cycles the scope over the chips on offer, skipping the workspace chip without one", () => {
    const withWorkspace = availableScopes(true);
    expect(withWorkspace).toEqual(["all", "workspace", "archived"]);
    expect(cycleScope("all", withWorkspace, 1)).toBe("workspace");
    expect(cycleScope("archived", withWorkspace, 1)).toBe("all");
    expect(cycleScope("all", withWorkspace, -1)).toBe("archived");
    const without = availableScopes(false);
    expect(cycleScope("all", without, 1)).toBe("archived");
    expect(cycleScope("archived", without, -1)).toBe("all");
    // A scope that vanished (no workspace any more) restarts at the first.
    expect(cycleScope("workspace", without, 1)).toBe("all");
  });
});
