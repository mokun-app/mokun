import { describe, expect, it } from "vitest";

import { defaultSettings } from "../../settings/default-settings.js";
import { addAllowedCommands } from "./settings-command-actions.js";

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

  it("keeps an answer for the project of the chat that asked", async () => {
    const allowed: unknown[] = [];
    const deps = {
      changeSettings: async () => {
        throw new Error("the app's list must stay as it is");
      },
      standingGrants: {
        projectOf: ({ toolCallId }: { toolCallId?: string }) => `/work/${toolCallId}`,
        allowInProject: (project: string, prefixes: readonly string[]) =>
          void allowed.push([project, prefixes])
      }
    };
    await addAllowedCommands(deps as never, {
      prefixes: ["npm test"],
      scope: "project",
      toolCallId: "station"
    });
    expect(allowed).toEqual([["/work/station", ["npm test"]]]);
  });
});
