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

  it("keeps the runtime's order and headings while nothing is typed", () => {
    const listed = commands.map((entry) => ({ ...entry, group: "mokun" }));
    expect(filterComposerCommands(listed, "", "chat").map((c) => [c.group, c.id])).toEqual([
      ["mokun", "research"],
      ["mokun", "skill-x"]
    ]);
    expect(filterComposerCommands(listed, "review", "chat")).toHaveLength(0);
  });

  it("counts only the name while one matches, the closest first and under no heading", () => {
    const command = (id: string, detail = "") => ({
      id,
      label: id,
      category: "Skill",
      group: "skills",
      detail
    });
    const list = [
      command("poster", "Not for a commit message."),
      command("pre-commit"),
      command("commit-notes"),
      command("compact"),
      command("commit")
    ];
    const found = (query: string) => filterComposerCommands(list, query, "code");
    expect(found("commit").map((c) => c.id)).toEqual(["commit", "commit-notes", "pre-commit"]);
    expect(found("commit").every((c) => c.group === undefined)).toBe(true);
    expect(found("message").map((c) => c.id)).toEqual(["poster"]);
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
