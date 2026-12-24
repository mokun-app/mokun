import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  formatDesignMomentReport,
  readDesignMomentEvents,
  summarizeDesignMoments
} from "./design-moment-report.js";
import type { ReplayDesignMomentEventV1 } from "../agent/trace/types.js";

let sequence = 0;
function moment(
  partial: Partial<ReplayDesignMomentEventV1> & Pick<ReplayDesignMomentEventV1, "moment">
): ReplayDesignMomentEventV1 {
  return {
    type: "design_moment",
    sequence: ++sequence,
    recordedAt: "2026-11-01T10:00:00.000Z",
    outcome: "ok",
    durationMs: 100,
    ...partial
  };
}

describe("summarizeDesignMoments", () => {
  it("gives p50 / p90 over the ok rows per moment, variant and serving class", () => {
    const durations = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
    const events = [
      ...durations.map((durationMs) =>
        moment({ moment: "history_step", variant: "undo", servingClass: "hosted", durationMs })
      ),
      moment({
        moment: "history_step",
        variant: "undo",
        servingClass: "hosted",
        durationMs: 9,
        outcome: "failed"
      }),
      moment({
        moment: "history_step",
        variant: "undo",
        servingClass: "local_fragile",
        durationMs: 250
      }),
      moment({ moment: "first_draft", variant: "new_replace", durationMs: 4000 })
    ];
    const rows = summarizeDesignMoments(events);
    expect(rows.map((row) => [row.moment, row.variant, row.servingClass])).toEqual([
      ["first_draft", "new_replace", "unknown"],
      ["history_step", "undo", "hosted"],
      ["history_step", "undo", "local_fragile"]
    ]);
    expect(rows[1]).toMatchObject({ count: 11, ok: 10, failed: 1, p50Ms: 500, p90Ms: 900 });
    expect(rows[2]).toMatchObject({ count: 1, p50Ms: 250, p90Ms: 250 });
  });

  it("counts a fallback without letting its wait into the percentiles", () => {
    const [row] = summarizeDesignMoments([
      moment({
        moment: "quick_edit",
        servingClass: "hosted",
        outcome: "fallback",
        durationMs: 7000
      }),
      moment({ moment: "quick_edit", servingClass: "hosted", durationMs: 1200 })
    ]);
    expect(row).toMatchObject({ count: 2, ok: 1, fallback: 1, p50Ms: 1200 });
  });

  it("formats a table, and says so when there is nothing", () => {
    expect(formatDesignMomentReport([])).toBe("no design moments recorded");
    const table = formatDesignMomentReport(
      summarizeDesignMoments([
        moment({ moment: "edit_saved", variant: "style", servingClass: "hosted" })
      ])
    );
    expect(table.split("\n")[0]).toMatch(/^moment\s+variant\s+class\s+n\s+ok/);
    expect(table).toContain("edit_saved");
    expect(table).toContain("100 ms");
  });
});

describe("readDesignMomentEvents", () => {
  it("reads design moments from every trace file, skipping other rows, junk and old rows", async () => {
    const dir = await makeTempDir("design-moment-report-");
    await mkdir(path.join(dir, "sess-a"), { recursive: true });
    const keep = moment({ moment: "edit_saved", variant: "text" });
    const old = moment({ moment: "edit_saved", recordedAt: "2026-10-01T00:00:00.000Z" });
    await writeFile(
      path.join(dir, "sess-a", "1.jsonl"),
      [
        JSON.stringify({ type: "trace_header", version: 1 }),
        JSON.stringify(keep),
        JSON.stringify(old),
        JSON.stringify({ ...keep, moment: "not_a_moment" }),
        '{"type":"design_moment","moment":"edit_saved","durationMs":'
      ].join("\n")
    );
    await writeFile(path.join(dir, "sess-a", "notes.txt"), JSON.stringify(keep));
    expect(await readDesignMomentEvents(dir)).toEqual([keep, old]);
    expect(
      await readDesignMomentEvents(dir, { sinceMs: Date.parse("2026-11-01T00:00:00Z") })
    ).toEqual([keep]);
    expect(await readDesignMomentEvents(path.join(dir, "missing"))).toEqual([]);
  });
});
