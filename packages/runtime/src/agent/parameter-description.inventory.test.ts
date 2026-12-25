import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { compactToolDefinitions } from "../tools/compact-tool-schemas.js";
import {
  PARAMETER_DESCRIPTION_MAX_CHARS,
  hasBalancedGroups,
  shortenParameterDescription
} from "../tools/parameter-description-shortener.js";

function collectDescriptions(value: unknown, path: string, out: Array<[string, string]>): void {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === "description" && typeof child === "string") out.push([path, child]);
    else collectDescriptions(child, `${path}.${key}`, out);
  }
}

const DANGLING_END_RE = /(?:\be\.g\.?|\(e\.g\.?|\bi\.e\.?|[:,])\s*…?$/;

describe("shortened parameter descriptions on every builtin wire spec", () => {
  const rows: Array<[string, string]> = [];
  for (const spec of compactToolDefinitions(BUILTIN_TOOLS)) {
    collectDescriptions(spec.function.parameters, spec.function.name, rows);
  }

  it("collects the shortened catalog", () => {
    expect(rows.length).toBeGreaterThan(100);
  });

  it("never ends on a dangling example marker or separator", () => {
    const offenders = rows.filter(([, text]) => DANGLING_END_RE.test(text));
    expect(offenders).toEqual([]);
  });

  it("keeps parentheses, brackets, quotes and backticks balanced", () => {
    const offenders = rows.filter(([, text]) => !hasBalancedGroups(text));
    expect(offenders).toEqual([]);
  });

  it("stays within the character cap", () => {
    // A shape-rendered spec (`wire-spec-shapes.ts`) is schema, not prose: the cap
    // holds for its lead sentence; its field notes are capped on their own.
    const prose = (text: string) => text.split(/(?:^| )Shape: /)[0]!;
    const offenders = rows.filter(
      ([, text]) => prose(text).length > PARAMETER_DESCRIPTION_MAX_CHARS
    );
    expect(offenders).toEqual([]);
  });

  it("describes every shell_task parameter, including action", () => {
    const shellTask = compactToolDefinitions(BUILTIN_TOOLS).find(
      (spec) => spec.function.name === "shell_task"
    );
    const properties = (
      shellTask?.function.parameters as {
        properties: Record<string, { description?: string }>;
      }
    ).properties;
    for (const [name, schema] of Object.entries(properties)) {
      expect(schema.description, name).toBeTruthy();
    }
  });
});

describe("shortenParameterDescription", () => {
  it("does not end a sentence at an abbreviation", () => {
    expect(shortenParameterDescription('Only these globs, e.g. ["*.ts"]. More detail.')).toBe(
      'Only these globs, e.g. ["*.ts"].'
    );
    expect(shortenParameterDescription("A date (e.g. 2025-01-01). Later text.")).toBe(
      "A date (e.g. 2025-01-01)."
    );
    expect(shortenParameterDescription("Pick one, i.e. the first. Rest.")).toBe(
      "Pick one, i.e. the first."
    );
    expect(shortenParameterDescription("Tabs vs. spaces here. Rest.")).toBe(
      "Tabs vs. spaces here."
    );
  });

  it("does not split inside quotes, backticks or parentheses", () => {
    expect(shortenParameterDescription("Run `a. b` now. Rest.")).toBe("Run `a. b` now.");
    expect(shortenParameterDescription('Say "Hi. There" first. Rest.')).toBe(
      'Say "Hi. There" first.'
    );
    expect(shortenParameterDescription("Value (one. two) here. Rest.")).toBe(
      "Value (one. two) here."
    );
  });

  it("ends at etc. only when a new sentence follows", () => {
    expect(shortenParameterDescription("Files, dirs, etc. Next sentence.")).toBe(
      "Files, dirs, etc."
    );
    expect(shortenParameterDescription("Files, dirs, etc. are fine. Next.")).toBe(
      "Files, dirs, etc. are fine."
    );
  });

  it("keeps the example over a generic aside when the sentence is too long", () => {
    const text =
      'Optional path globs for this slice (hints for the active step), e.g. ["src/**"], ["crates/engine/**"], ["*"]. Not feature names.';
    expect(shortenParameterDescription(text)).toBe(
      'Optional path globs for this slice, e.g. ["src/**"].'
    );
  });

  it("keeps code parentheses that are not prose asides", () => {
    expect(
      shortenParameterDescription(
        "structural: AST pattern with $NAME/$$$ holes, e.g. 'function $NAME($$$ARGS)'."
      )
    ).toBe("structural: AST pattern with $NAME/$$$ holes, e.g. 'function $NAME($$$ARGS)'.");
  });

  it("word-cuts without a dangling marker or open group", () => {
    const short = shortenParameterDescription(
      "Optional destination path relative to the workspace root of the project (e.g. assets/sprites/hero.png)."
    );
    expect(short.length).toBeLessThanOrEqual(PARAMETER_DESCRIPTION_MAX_CHARS);
    expect(short).not.toMatch(DANGLING_END_RE);
    expect(hasBalancedGroups(short)).toBe(true);
  });
});
