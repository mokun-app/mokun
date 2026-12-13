import { describe, expect, it } from "vitest";

import {
  appendShellEffects,
  parseShellEffects,
  toModelFacingShellEffects
} from "./shell-effects.js";

describe("shell effect governance", () => {
  it("round-trips the model-visible effects marker", () => {
    const output = appendShellEffects("ok", {
      touched: ["src/a.ts"],
      deleted: ["src/old.ts"]
    });
    expect(parseShellEffects(output)).toEqual({
      touched: ["src/a.ts"],
      deleted: ["src/old.ts"]
    });
    expect(output).not.toContain('"kind":"diagnostic"');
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
