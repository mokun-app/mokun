import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { railHeader, type RailHeaderChip, type RailHeaderPart } from "./rail-header.js";

interface HeaderCase {
  name: string;
  headlineText?: string;
  chips: RailHeaderChip[];
  runningThoughtLabel: string | null;
  expanded: boolean;
  hasFoldedRows: boolean;
  title: RailHeaderPart[];
  clock: string | null;
  trailing: string | null;
  chipsLine: RailHeaderPart[];
  showsDiff: boolean;
}

const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/rail-header.json", import.meta.url), "utf8")
) as { timeKeys: string[]; runningThoughtKey: string; cases: HeaderCase[] };

describe("contracts/rail-header.json", () => {
  for (const entry of contract.cases) {
    it(entry.name, () => {
      const header = railHeader({
        headlineText: entry.headlineText,
        chips: entry.chips,
        runningThoughtLabel: entry.runningThoughtLabel,
        expanded: entry.expanded,
        hasFoldedRows: entry.hasFoldedRows
      });
      expect(header.title).toEqual(
        entry.title.map((p) => ({ text: p.text, failed: p.failed === true }))
      );
      expect(header.clock).toBe(entry.clock);
      expect(header.trailing).toBe(entry.trailing);
      expect(header.showsDiff).toBe(entry.showsDiff);
      expect(header.chipsLine).toEqual(
        entry.chipsLine.map((p) => ({ text: p.text, failed: p.failed === true }))
      );
    });
  }
});
