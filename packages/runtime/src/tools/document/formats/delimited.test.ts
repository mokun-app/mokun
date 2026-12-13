/**
 * A large CSV is read in slices: the event loop gets turns while its rows are
 * split, parsed and rendered, and the unit that comes out is the one a single
 * unbroken pass built.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { CooperativeSlice, DEFAULT_SLICE_MS } from "../../../utils/cooperative-slice.js";
import { delimitedUnitsFromTextSteps, readDelimitedUnits } from "./delimited.js";

/** Invented bookkeeping export: preamble, decimal commas, a quoted multi-line note, ~14k rows. */
function bookingsCsv(): string {
  const rows = [
    "Buchungsexport Musterfirma GmbH;;;;",
    "Stand 2025-03-31;;;;",
    "Datum;Konto;Betrag;Kostenstelle;Text"
  ];
  for (let i = 0; i < 14_000; i++) {
    const note =
      i % 500 === 0 ? `"Sammelbuchung\nSammelposten ${i}"` : `Wartung Standort ${i % 60}`;
    rows.push(
      `2025-03-${String((i % 28) + 1).padStart(2, "0")};${4000 + (i % 90)};${(i * 37) % 9000},${String(i % 100).padStart(2, "0")};KS-${100 + (i % 25)};${note}`
    );
  }
  return rows.join("\n");
}

describe("a large CSV", () => {
  it("is read while the event loop keeps its turns", async () => {
    const file = path.join(makeTempDirSync("mokun-csv-"), "buchungen.csv");
    writeFileSync(file, bookingsCsv());
    const yielded = vi.spyOn(CooperativeSlice.prototype, "yield");
    // Every clock read finds the slice used up, so the number of turns the loop
    // is handed does not depend on how fast this machine parses.
    let clock = 0;
    const now = vi.spyOn(performance, "now").mockImplementation(() => (clock += DEFAULT_SLICE_MS));
    let ticks = 0;
    let reading = true;
    const tick = (): void => {
      ticks++;
      if (reading) setImmediate(tick);
    };
    setImmediate(tick);

    const [unit] = await readDelimitedUnits(file);

    reading = false;
    now.mockRestore();
    const yields = yielded.mock.calls.length;
    yielded.mockRestore();
    expect(unit?.tables?.[0]?.rows).toHaveLength(14_003);
    expect(unit?.text).toContain("decimal comma");
    expect(yields).toBeGreaterThan(2);
    expect(ticks).toBeGreaterThan(2);
  });

  it("pauses between slices of cells and gives the unit of an unbroken pass", () => {
    const steps = delimitedUnitsFromTextSteps(bookingsCsv(), { title: "buchungen.csv" });
    let pauses = 0;
    let step = steps.next();
    for (; !step.done; step = steps.next()) pauses += 1;
    // 70k cells in slices of 16 K, plus the split, the row addresses and the markdown.
    expect(pauses).toBeGreaterThan(10);

    const digest = createHash("sha256").update(JSON.stringify(step.value)).digest("hex");
    // Digest of the unit the unsliced reader built from this very text.
    expect(digest.slice(0, 16)).toBe("c80840760cdb296c");
  });
});
