import { describe, expect, it } from "vitest";
import {
  composerProjectRows,
  composerTagProject,
  instructionsLine
} from "./composer-project-tag.js";

const garden = { id: "garden", name: "Garden", workspaceRoot: "/data/Chat Projects/garden" };
const shared = {
  id: "default-chat",
  name: "Chats",
  workspaceRoot: "/data/Chat",
  isSharedChatSpace: true
};
const design = {
  id: "d",
  name: "Pitch",
  workspaceRoot: "/data/Chat Projects/d",
  design: {} as never
};

describe("composer project tag", () => {
  const base = {
    offered: true,
    incognito: false,
    projectId: null,
    workspaceRoot: "/data/Chat Projects/garden/",
    projects: [shared, design, garden]
  };

  it("names the chat project the open chat sits in, whatever the slash at the end of its path", () => {
    expect(composerTagProject(base)).toBe(garden);
  });

  it("takes the project the chat's catalog row names before comparing folders", () => {
    expect(
      composerTagProject({
        ...base,
        projectId: "garden",
        workspaceRoot: "/data/Chat Projects/garden/chats/s1"
      })
    ).toBe(garden);
    expect(composerTagProject({ ...base, projectId: "default-chat" })).toBeNull();
  });

  it("names none for the shared space, a design, an incognito chat or another surface", () => {
    expect(composerTagProject({ ...base, workspaceRoot: "/data/Chat" })).toBeNull();
    expect(composerTagProject({ ...base, workspaceRoot: "/data/Chat Projects/d" })).toBeNull();
    expect(composerTagProject({ ...base, incognito: true })).toBeNull();
    expect(composerTagProject({ ...base, offered: false })).toBeNull();
    expect(composerTagProject({ ...base, workspaceRoot: null })).toBeNull();
  });

  it("says what the project puts into the chat and where each piece is edited", () => {
    const rows = composerProjectRows(
      {
        ...garden,
        documentCount: 2,
        readOnlyPathCount: 1,
        workingFolder: { path: "/w/Beds", label: "Beds" },
        designSystem: "Paper"
      },
      "\n  Answer in rhymes.\nSecond line"
    );
    expect(rows.map((row) => [row.id, row.value, row.section])).toEqual([
      ["instructions", "Answer in rhymes.", "instructions"],
      ["files", "2 files, 1 paths", "sources"],
      ["workingFolder", "Beds", "general"],
      ["designSystem", "Paper", "general"]
    ]);
  });

  it("shows no value where the project has nothing", () => {
    expect(instructionsLine(null)).toBeUndefined();
    expect(instructionsLine("   \n")).toBeUndefined();
    expect(composerProjectRows(garden, null).map((row) => row.value)).toEqual([
      undefined,
      undefined
    ]);
  });
});
