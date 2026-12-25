import { describe, expect, it } from "vitest";
import type { EvidenceRecord } from "../evidence/types.js";
import { formatEvidenceLines } from "./compaction-facts.js";
import { parseSpawnSubAgentArgs } from "../../skills/sub-agent-tool-args.js";
import { coerceDynamicBrowserRecords } from "./web-collection-policy.js";

// One unit per script: a Latin letter, a Han character (3 Latin equivalents),
// a Cyrillic letter (1.25), and an astral Han character (a surrogate pair).
const SCRIPTS = {
  latin: "a",
  cjk: "字",
  cyrillic: "ж",
  astral: "𠮷"
} as const;

function isWhole(text: string): boolean {
  // A cut that splits a surrogate pair leaves a lone surrogate.
  return !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(text);
}

describe("budgets on human text count Latin equivalents and never split a character", () => {
  it.each(Object.entries(SCRIPTS))("evidence summary line (%s)", (script, unit) => {
    const record = {
      checkId: "check",
      outcome: "failed",
      summary: unit.repeat(400)
    } as unknown as EvidenceRecord;
    const [line] = formatEvidenceLines([record]);
    const summary = line!.replace("check failed — ", "");
    expect(isWhole(summary)).toBe(true);
    // Dense scripts weigh 3, so the same budget keeps fewer characters.
    const kept = [...summary].length;
    expect(kept).toBeLessThanOrEqual(120);
    if (script === "cjk") expect(kept).toBe(40);
    if (script === "latin") expect(kept).toBe(120);
  });

  it.each(Object.entries(SCRIPTS))("dynamic browser record text (%s)", (script, unit) => {
    const [record] = coerceDynamicBrowserRecords(
      {
        records: [{ title: unit.repeat(500), text: unit.repeat(3_000), url: "https://x.test/p/1" }]
      },
      "https://x.test"
    );
    expect(isWhole(record!.text)).toBe(true);
    expect(isWhole(record!.title ?? "")).toBe(true);
    if (script === "cjk") {
      expect([...record!.text].length).toBeLessThan(2_000);
      expect([...record!.title!].length).toBe(80);
    }
    if (script === "latin") expect(record!.text.length).toBe(2_000);
  });

  it.each(Object.entries(SCRIPTS))(
    "sub-agent description from the first line (%s)",
    (script, unit) => {
      const parsed = parseSpawnSubAgentArgs(
        JSON.stringify({ prompt: `${unit.repeat(200)}\nrest` })
      );
      expect(isWhole(parsed!.description)).toBe(true);
      if (script === "cjk") expect([...parsed!.description].length).toBeLessThan(80);
      if (script === "latin") expect(parsed!.description.length).toBe(80);
    }
  );
});
