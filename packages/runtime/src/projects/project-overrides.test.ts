import { mkdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

import { defaultSettings } from "../settings/default-settings.js";
import { canonicalizePath } from "../utils/canonical-path.js";
import { storeSwitches } from "../chat/app-switches.js";
import { listProjectOverrides } from "./project-overrides.js";

describe("listProjectOverrides", () => {
  it("names the projects that differ from the app, with the values that do", () => {
    const configDir = makeTempDirSync("mokun-overrides-");
    const home = makeTempDirSync("mokun-overrides-work-");
    const [station, harbour] = ["station", "harbour"].map((name) => path.join(home, name));
    for (const root of [station!, harbour!]) {
      mkdirSync(root);
      const host = {
        settings: defaultSettings,
        configDir,
        isChatMode: false,
        workspaceRoot: root,
        mcpStacks: { reload: async () => {}, reloadAll: async () => {} },
        applySkillFilter: () => {},
        bumpSkillsVersion: () => {}
      };
      const mode = root === station ? "require" : defaultSettings.shellOsSandboxMode;
      storeSwitches(host as never, "project", root, { shellOsSandboxMode: mode! });
    }
    expect(
      listProjectOverrides({
        configDir,
        app: defaultSettings,
        codeRoots: [station!, harbour!, path.join(home, "gone")]
      })
    ).toEqual([
      {
        name: "station",
        workspaceRoot: canonicalizePath(station!),
        switches: { shellOsSandboxMode: "require" }
      }
    ]);
  });
});
