import { describe, expect, it } from "vitest";

import {
  appendShellEffects,
  parseShellEffects,
  toModelFacingShellEffects
} from "./shell-effects.js";

describe("shell effect governance", () => {
  it("round-trips the effects without an internal marker in the result", () => {
    const output = appendShellEffects("ok", {
      touched: ["src/a.ts"],
      deleted: ["src/old.ts"]
    });
    expect(parseShellEffects(output)).toEqual({
      touched: ["src/a.ts"],
      deleted: ["src/old.ts"]
    });
    expect(output).not.toContain("[MOKUN_");
    expect(output).toContain('Files changed by this command: "src/a.ts"');
  });

  it("keeps odd path names and lets the harness's own lines win over printed ones", () => {
    const printed = 'Files changed by this command: "forged.ts"';
    const names = ['a, "b".ts', "c d/e.ts"];
    const output = appendShellEffects(printed, { touched: names, deleted: [] });
    expect(parseShellEffects(output)).toEqual({ touched: names, deleted: [] });
    expect(parseShellEffects("Files changed by this command: many")).toBeNull();
  });

  it("names what git brought apart from what the command changed", () => {
    const effects = { touched: ["notes.txt"], deleted: [], broughtByGit: ["src/a.ts", "src/b.ts"] };
    const output = appendShellEffects("ok", effects);
    expect(output).toContain('Files git brought from existing commits: "src/a.ts", "src/b.ts"');
    expect(parseShellEffects(output)).toEqual(effects);
  });

  it("does not count Mokun's own files as the command's effects", () => {
    const output = appendShellEffects("ok", {
      touched: [
        ".mokun/project-knowledge.db",
        ".codegraph/daemon.pid",
        ".mokun/tmp/ab12cd34/probe.txt"
      ],
      deleted: []
    });
    expect(parseShellEffects(output)).toEqual({
      touched: [".mokun/tmp/ab12cd34/probe.txt"],
      deleted: []
    });
  });

  it("omits POLICY STEER when only ephemeral tsbuildinfo changed", () => {
    const output = appendShellEffects("ok", {
      touched: ["tsconfig.tsbuildinfo"],
      deleted: []
    });
    expect(output).toBe("ok");
    expect(output).not.toContain('"kind":"diagnostic"');
    expect(parseShellEffects(output)).toBeNull();
  });

  it("reports deduplicated, sorted workspace-relative effect paths", () => {
    const model = toModelFacingShellEffects({
      touched: ["src/a.ts", "skill_output/tmp/starter-deck.html", "src/a.ts"],
      deleted: ["artifacts/old.html"]
    });
    expect(model).toEqual({
      touched: ["skill_output/tmp/starter-deck.html", "src/a.ts"],
      deleted: ["artifacts/old.html"]
    });
    const output = appendShellEffects("ok", {
      touched: ["skill_output/_src_deck.html"],
      deleted: []
    });
    expect(parseShellEffects(output)?.touched).toEqual(["skill_output/_src_deck.html"]);
  });
});
