import { describe, expect, it } from "vitest";

import { defaultSettings } from "../../settings/default-settings.js";
import { addAllowedCommands, listAllowedCommands } from "./settings-command-actions.js";

describe("listAllowedCommands", () => {
  it("names where each prefix comes from and which of the user's own do nothing", () => {
    const settings = {
      ...defaultSettings,
      allowedCommands: ["ls", "npm", "npm test", "<main>"]
    };
    expect(listAllowedCommands({ getSettings: () => settings })).toEqual({
      commands: [
        { prefix: "ls", origin: "shipped" },
        { prefix: "npm", origin: "user" },
        { prefix: "npm test", origin: "user", cleanup: "covered" },
        { prefix: "<main>", origin: "user", cleanup: "unusable" }
      ]
    });
  });
});

describe("addAllowedCommands", () => {
  it("hands every named prefix on, also one the list already holds", async () => {
    let settings = { ...defaultSettings, allowedCommands: ["cat"] };
    const named: string[][] = [];
    await addAllowedCommands(
      {
        allowShippedEverywhere: (prefixes) => void named.push([...prefixes]),
        changeSettings: async (change) => {
          settings = change(settings);
        }
      },
      { prefixes: [" cat ", "npm"] }
    );
    expect(named).toEqual([["cat", "npm"]]);
    expect(settings.allowedCommands).toEqual(["cat", "npm"]);
  });
});
