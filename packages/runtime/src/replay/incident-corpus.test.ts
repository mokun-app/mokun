import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { validateIncidentFixture } from "./fixture-validator.js";
import { runToolArgsReplay } from "./replay-runner.js";
import type { IncidentFixtureV1 } from "../agent/trace/types.js";

const FIXTURE_DIR = path.resolve(process.cwd(), "fixtures/incidents");

async function loadFixtures(): Promise<Array<{ file: string; fixture: IncidentFixtureV1 }>> {
  const files = (await readdir(FIXTURE_DIR)).filter((file) => file.endsWith(".json")).sort();
  return Promise.all(
    files.map(async (file) => {
      const fixture = JSON.parse(await readFile(path.join(FIXTURE_DIR, file), "utf8")) as unknown;
      validateIncidentFixture(fixture);
      return { file, fixture };
    })
  );
}

describe("incident replay corpus", () => {
  it("contains a sanitized, uniquely-identified fixture for every known incident", async () => {
    const fixtures = await loadFixtures();
    expect(fixtures).toHaveLength(13);
    const ids = new Set<string>();
    for (const { fixture } of fixtures) {
      expect(ids.has(fixture.id)).toBe(false);
      ids.add(fixture.id);
    }
  });

  // Every fixture must replay clean: captured-only fixtures prove they are
  // structurally replayable; live_tool_args fixtures re-run their recorded
  // arguments and output through the current airlock and assert the resulting
  // ToolOutcome. A regression that stops reporting a dropped table (or drops
  // a rejected path) flips a call to "mismatched" and fails here.
  it("replays every corpus fixture to a matched report", async () => {
    for (const { file, fixture } of await loadFixtures()) {
      const report = await runToolArgsReplay(fixture);
      const mismatch = report.calls.find((call) => call.outcomeMismatch);
      expect(
        mismatch?.outcomeMismatch,
        `${file}: ${mismatch?.outcomeMismatch ?? ""}`
      ).toBeUndefined();
      expect(report.matched, `${file} did not replay clean`).toBe(true);
    }
  });

  // Named guards for the fidelity-gate incidents: the airlock must turn a
  // narrowing tool result into ok_partial with the dropped units named. These
  // are the incidents that shipped as silent "success" before Harness 2.0.
  it.each([
    ["03-hollow-docx-tables.json", "4 tables"],
    ["01-slice-allowed-patterns.json", "slice pattern"]
  ])("%s resolves to ok_partial reporting %s", async (file, droppedNeedle) => {
    const fixture = JSON.parse(
      await readFile(path.join(FIXTURE_DIR, file), "utf8")
    ) as IncidentFixtureV1;
    const report = await runToolArgsReplay(fixture);
    const call = report.calls[0];
    expect(call?.airlockOutcome?.status).toBe("ok_partial");
    const droppedText = (call?.airlockOutcome?.fidelity?.dropped ?? [])
      .map((entry) => entry.what)
      .join(" ");
    expect(droppedText).toContain(droppedNeedle);
  });
});
