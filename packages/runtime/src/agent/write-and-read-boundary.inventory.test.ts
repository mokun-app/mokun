import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { PATH_ARG_ALIASES } from "./dialect/path-arg-aliases.js";
import { resolveToolCallEffects, TOOL_EFFECTS } from "../tools/tool-effects.js";
import { resolveWriteReadBoundary, callPathSubject } from "./permission/permission-call-subject.js";

/**
 * A call that writes inside the workspace and declares a read outside it is
 * judged for both halves: the write verdict never hides the read question.
 */
function writeKeys(toolName: string): string[] {
  const row = TOOL_EFFECTS[toolName];
  const candidates = new Set<string>([
    ...(row?.writeScopeArguments ?? []),
    ...(row?.pathArguments.map((spec) => spec.key) ?? []),
    ...Object.keys(PATH_ARG_ALIASES[toolName] ?? {})
  ]);
  return [...candidates].filter((key) => {
    const effects = resolveToolCallEffects(toolName, { [key]: "inside.csv" });
    return (
      effects?.writesFiles === true &&
      (effects.writeScopeArguments?.includes(key) === true ||
        effects.pathArguments.some((spec) => spec.key === key))
    );
  });
}

describe("write + external read boundary", () => {
  const workspaceRoot = makeTempDirSync("write-read-boundary-");
  const outside = path.join(makeTempDirSync("outside-folder-"), "data");
  const rows = Object.entries(TOOL_EFFECTS).filter(
    ([, spec]) => (spec.externalReadArguments?.length ?? 0) > 0
  );

  it("covers at least the analysis writer", () => {
    expect(rows.map(([name]) => name)).toContain("run_analysis");
  });

  for (const [toolName, spec] of rows) {
    const keys = writeKeys(toolName);
    if (keys.length === 0) continue;
    it(`${toolName}: an in-workspace write with an outside read is never allowed`, () => {
      const readKey = spec.externalReadArguments![0]!;
      const argumentsJson = JSON.stringify({ [keys[0]!]: "inside.csv", [readKey]: [outside] });
      const { readPaths } = callPathSubject(toolName, argumentsJson);
      expect(readPaths).toContain(outside);
      const verdict = resolveWriteReadBoundary({
        toolName,
        toolArgumentsJson: argumentsJson,
        readPaths,
        storedRuleCoversPaths: false,
        workspaceRoot,
        getAllowedPathPrefixes: undefined,
        getReadRoots: undefined
      });
      expect(verdict?.decision).toMatch(/^(ask|deny)$/);
    });
  }
});
