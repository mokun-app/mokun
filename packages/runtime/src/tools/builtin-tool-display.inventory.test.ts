import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

import { deriveStepDetail } from "../agent/presentation/display-detail.js";
import { isStructuredText, MAX_OUTCOME_CHARS } from "../agent/presentation/display-detail-gate.js";
import { deriveStepOutcome } from "../agent/presentation/display-outcome.js";
import type { StepDetail } from "../contracts/presentation-types.js";
import { BUILTIN_TOOLS } from "./agent-tools.js";
import { BUILTIN_TOOL_DISPLAY, toolDisplayCard } from "./builtin-tool-display.js";
import type { DisplayBlock, ToolDisplayExamples } from "./definitions/tool-display-examples.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const BLOCKS: readonly DisplayBlock[] = ["facts", "checks", "list", "output", "images"];
const GENERIC_FAILURE = JSON.stringify({ ok: false, code: "E_SAMPLE", target: "notes.md" });

async function loadExamples(): Promise<Record<string, ToolDisplayExamples[string]>> {
  const files = [HERE, join(HERE, "definitions"), join(HERE, "web")].flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => name.endsWith(".display-examples.ts"))
      .map((name) => join(dir, name))
  );
  const merged: Record<string, ToolDisplayExamples[string]> = {};
  for (const file of files) {
    const module = (await import(pathToFileURL(file).href)) as {
      DISPLAY_EXAMPLES?: ToolDisplayExamples;
    };
    Object.assign(merged, module.DISPLAY_EXAMPLES ?? {});
  }
  return merged;
}

const EXAMPLES = await loadExamples();
const TOOL_NAMES = BUILTIN_TOOLS.map((tool) => tool.function.name);

/** Every string of the detail a person reads without opening the raw control. */
function visibleTexts(detail: StepDetail, toolName: string): string[] {
  const texts = [
    detail.failure,
    ...(detail.facts ?? []).flatMap((fact) => [fact.label, fact.value]),
    ...(detail.checks ?? []).flatMap((check) => [check.label, check.note]),
    ...(detail.list?.records ?? []).flatMap((record) => [
      record.title,
      ...(record.fields ?? []).map((field) => field.value)
    ])
  ];
  const { output } = detail;
  const behindControl = detail.list !== undefined || output?.rawLabel !== undefined;
  if (output && !behindControl && toolDisplayCard(toolName)?.kind !== "program") {
    texts.push(output.preview);
  }
  return texts.filter((text): text is string => typeof text === "string");
}

describe("builtin tool display inventory", () => {
  it("declares no card for a tool that does not exist", () => {
    const unknown = Object.keys(BUILTIN_TOOL_DISPLAY).filter((name) => !TOOL_NAMES.includes(name));
    expect(unknown).toEqual([]);
  });

  it.each(TOOL_NAMES)("%s declares a display card and an example", (toolName) => {
    expect(
      toolDisplayCard(toolName),
      "card in the .display.ts beside its definition"
    ).toBeDefined();
    expect(EXAMPLES[toolName], "example in the .display-examples.ts beside it").toBeDefined();
  });

  it.each(Object.keys(EXAMPLES))("%s draws its example as declared", (toolName) => {
    const example = EXAMPLES[toolName]!;
    const detail = deriveStepDetail({
      toolName,
      output: example.success,
      args: example.args,
      failed: false
    });
    const drawn = BLOCKS.filter((block) => detail?.[block] !== undefined);
    expect(drawn).toEqual(BLOCKS.filter((block) => example.shows.includes(block)));
    expect(detail?.failure).toBeUndefined();
    for (const text of visibleTexts(detail ?? {}, toolName)) {
      expect(isStructuredText(text), `structured text shown: ${text.slice(0, 80)}`).toBe(false);
    }
  });

  it.each(Object.keys(EXAMPLES))("%s names its outcome as declared", (toolName) => {
    const example = EXAMPLES[toolName]!;
    const outcome = deriveStepOutcome({
      toolName,
      output: example.success,
      args: example.args,
      failed: false
    });
    expect(outcome?.text).toBe(example.outcome);
    if (outcome) {
      expect(outcome.text.length).toBeLessThanOrEqual(MAX_OUTCOME_CHARS);
      expect(isStructuredText(outcome.text)).toBe(false);
    }
  });

  it.each(Object.keys(EXAMPLES))("%s shows a failure a person can read", (toolName) => {
    const example = EXAMPLES[toolName]!;
    const detail = deriveStepDetail({
      toolName,
      output: example.failure ?? GENERIC_FAILURE,
      args: example.args,
      failed: true
    });
    const texts = visibleTexts(detail ?? {}, toolName);
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      expect(isStructuredText(text), `structured text shown: ${text.slice(0, 80)}`).toBe(false);
    }
  });
});
