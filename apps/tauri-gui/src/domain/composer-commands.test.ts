import { describe, expect, it } from "vitest";
import {
  composerSendOptions,
  filterComposerCommands,
  insertCommand,
  leadingCommand,
  readComposerCommands,
  slashQuery,
  type ComposerCommandView
} from "./composer-commands.js";

const commands: ComposerCommandView[] = [
  { id: "review", label: "Review", category: "Code", detail: "Find bugs", surfaces: ["code"] },
  { id: "research", label: "Research", category: "Analyze", detail: "Gather sources" },
  {
    id: "skill-x",
    label: "Skill X",
    category: "Skill",
    detail: "Custom",
    source: "skill",
    skillId: "x"
  }
];

describe("composer-commands", () => {
  it("reads commands and drops malformed entries", () => {
    const parsed = readComposerCommands({
      commands: [
        { id: "review", label: "Review", category: "Code", detail: "d", surfaces: ["code"] },
        { id: "" },
        "nope"
      ]
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.surfaces).toEqual(["code"]);
  });

  it("filters by surface and ranks id/label/haystack matches", () => {
    expect(filterComposerCommands(commands, "", "chat").map((c) => c.id)).toEqual([
      "skill-x",
      "research"
    ]);
    expect(filterComposerCommands(commands, "rev", "code")[0]?.id).toBe("review");
    // category "Code" is code-only
    expect(filterComposerCommands(commands, "review", "chat")).toHaveLength(0);
  });

  it("puts a typed command before a skill that only mentions the word", () => {
    const command = (id: string, category: string, detail = "") => ({
      id,
      label: id,
      category,
      detail
    });
    const list = [
      command("poster", "Skill", "Not for a commit message."),
      command("commit-notes", "Skill"),
      command("compact", "Session"),
      command("commit", "Code")
    ];
    const ids = (query: string) =>
      filterComposerCommands(list, query, "code").map((entry) => entry.id);
    expect(ids("commit")).toEqual(["commit", "commit-notes", "poster"]);
    expect(ids("co")).toEqual(["commit-notes", "poster", "commit", "compact"]);
    expect(ids("")).toEqual(["commit-notes", "poster", "commit", "compact"]);
  });

  it("extracts the slash query only while typing a bare command", () => {
    expect(slashQuery("/rev")).toBe("rev");
    expect(slashQuery("/review this")).toBeNull();
    expect(slashQuery("hello")).toBeNull();
    expect(slashQuery("/")).toBe("");
  });

  it("resolves the leading command and inserts a selection", () => {
    expect(leadingCommand("/review the code", commands)?.id).toBe("review");
    expect(leadingCommand("no slash", commands)).toBeNull();
    expect(insertCommand("/res", "research")).toBe("/research ");
    expect(insertCommand("/rev some args", "review")).toBe("/review some args");
    expect(insertCommand("tidy this up", "review")).toBe("/review tidy this up");
  });

  it("builds the send extras once for composer and chips", () => {
    expect(composerSendOptions("plain text", commands, [])).toBeUndefined();
    expect(composerSendOptions("/review x", commands, ["github"])).toEqual({
      commandHint: commands[0],
      chatMcpServers: ["github"]
    });
    expect(composerSendOptions("plain", commands, ["github"])).toEqual({
      chatMcpServers: ["github"]
    });
  });
});
