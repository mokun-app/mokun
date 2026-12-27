import { describe, expect, it } from "vitest";

import { defaultSettings } from "../../settings/default-settings.js";
import { listAllowedCommands } from "./settings-command-actions.js";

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
