import { describe, expect, it } from "vitest";

import { orderComposerCommands } from "./composer-command-order.js";
import { composerCommandToHint, listComposerCommands } from "./commands.js";
import type { ComposerCommandHint } from "../contracts/composer-command-hint.js";

const EXTRA: ComposerCommandHint[] = [
  { id: "mcp__tides__today", source: "mcp-prompt" },
  { id: "release-notes", source: "command-file" },
  { id: "harbour-map", source: "skill" }
];

function list(surface: "chat" | "code", recent: string[] = []) {
  const builtins = listComposerCommands(surface).map(composerCommandToHint);
  return orderComposerCommands([...EXTRA, ...builtins], surface, recent);
}

describe("the order of the slash commands", () => {
  it("leads Mokun's own with what the surface is for, the user's additions after them", () => {
    const code = list("code");
    expect(code[0]).toMatchObject({ id: "review", group: "mokun" });
    expect(code.slice(-3).map((hint) => [hint.group, hint.id])).toEqual([
      ["skills", "harbour-map"],
      ["commands", "release-notes"],
      ["connections", "mcp__tides__today"]
    ]);
    expect(list("chat")[0]).toMatchObject({ category: "Create", group: "mokun" });
  });

  it("opens with the last three used that this surface offers, each listed once", () => {
    const recent = ["harbour-map", "gone", "review", "plan", "compact"];
    const chat = list("chat", recent);
    expect(chat.slice(0, 4).map((hint) => [hint.group, hint.id])).toEqual([
      ["recent", "harbour-map"],
      ["recent", "plan"],
      ["recent", "compact"],
      ["mokun", chat[3]!.id]
    ]);
    expect(new Set(chat.map((hint) => hint.id)).size).toBe(chat.length);
    expect(chat).toHaveLength(list("chat").length);
  });
});
