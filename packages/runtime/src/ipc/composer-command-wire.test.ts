import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { COMPOSER_COMMANDS } from "../agent/composer-command-catalog.js";
import { listComposerCommands, withComposerCommandIcon } from "../agent/commands.js";
import { COMPOSER_COMMAND_ICONS } from "../contracts/composer-command-hint.js";
import { DISPLAY_LOCALES } from "../utils/display-locale.js";
import { localizeActionResult } from "./localized-state.js";
import { handleSkillAction } from "./processors/skill-processor.js";

type Listed = {
  commands: Array<{ id: string; label: string; detail: string; iconKey: string; category: string }>;
};

const CONTRACT = JSON.parse(
  readFileSync(
    path.resolve(import.meta.dirname, "../../../../contracts/composer-command-icons.json"),
    "utf8"
  )
) as {
  fallback: string;
  icons: string[];
  commands: Array<{ id: string; iconKey: string; category: string; surfaces: string[] }>;
};

async function listed(params: unknown = { pages: true }): Promise<Listed> {
  const deps = {
    getWorkspaceSummary: () => "",
    skillService: {
      getSurfaceMode: () => "chat",
      discover: () => undefined,
      listCommandHints: () => [{ id: "house-style", label: "House style", source: "skill" }]
    }
  };
  const action = await handleSkillAction({ deps } as never, "listComposerCommands", params);
  return (action as unknown as { result: Listed }).result;
}

describe("listComposerCommands on the wire", () => {
  it("sends an icon key of the contract on every row", async () => {
    expect([...COMPOSER_COMMAND_ICONS].sort()).toEqual([...CONTRACT.icons].sort());
    expect(CONTRACT.icons).toContain(CONTRACT.fallback);
    const { commands } = await listed();
    for (const row of commands) expect(CONTRACT.icons, row.id).toContain(row.iconKey);
    expect(commands.find((row) => row.id === "house-style")?.iconKey).toBe("skill");
    expect(withComposerCommandIcon({ id: "x", source: "mcp-prompt" }).iconKey).toBe("connection");
    expect(withComposerCommandIcon({ id: "y", source: "command-file" }).iconKey).toBe("command");
  });

  it("lists the built-in commands of the catalog, id by id", () => {
    expect(CONTRACT.commands).toEqual(
      COMPOSER_COMMANDS.map(({ id, iconKey, category, surfaces }) => ({
        id,
        iconKey,
        category,
        surfaces: surfaces ?? ["chat", "code"]
      }))
    );
  });

  it("offers on each surface what the contract says", () => {
    for (const surface of ["chat", "code"] as const) {
      expect(listComposerCommands(surface).map((command) => command.id)).toEqual(
        CONTRACT.commands.filter((row) => row.surfaces.includes(surface)).map((row) => row.id)
      );
    }
  });

  it("offers the commands that open a page only to a client that can open one", async () => {
    const pages = async (params: unknown) =>
      (await listed(params)).commands.filter((row) => "opens" in row).map((row) => row.id);
    expect(await pages({ pages: true })).toEqual([
      "clear",
      "resume",
      "model",
      "context",
      "memory",
      "agents",
      "mcp",
      "skills"
    ]);
    expect(await pages({})).toEqual([]);
  });

  it("leaves `icon` unsent: a client draws that field as a glyph name", async () => {
    for (const row of (await listed()).commands) expect(row, row.id).not.toHaveProperty("icon");
  });

  it("words built-in commands in the caller's language, by id", async () => {
    const english = await listed();
    for (const locale of DISPLAY_LOCALES) {
      const shown = localizeActionResult("listComposerCommands", english, locale) as Listed;
      for (const command of listComposerCommands("chat")) {
        const row = shown.commands.find((entry) => entry.id === command.id)!;
        expect(row.label.trim(), `${locale} ${command.id}`).not.toBe("");
        expect(row.detail.trim(), `${locale} ${command.id}`).not.toBe("");
        expect(row.category).toBe(command.category);
        if (locale !== "en") expect(row.detail).not.toBe(command.detail);
      }
      expect(shown.commands.find((row) => row.id === "house-style")?.label).toBe("House style");
    }
    const german = localizeActionResult("listComposerCommands", english, "de") as Listed;
    expect(german.commands.find((row) => row.id === "plan")?.label).toBe("Planen");
  });
});
