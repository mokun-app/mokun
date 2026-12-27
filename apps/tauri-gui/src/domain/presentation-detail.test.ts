import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decideStepDetail, readStepDetail, type StepDetailView } from "./presentation-detail.js";
import { readChatMessage } from "./presentation.js";

describe("readStepDetail checks", () => {
  it("keeps well-formed checks and drops malformed ones", () => {
    const detail = readStepDetail({
      checks: [
        { label: "a[href]", passed: false, code: true, note: "Missing" },
        { label: "Heading", passed: true, note: "  " },
        { label: "", passed: true },
        { label: "No flag" },
        "text"
      ]
    });
    expect(detail?.checks).toEqual([
      { label: "a[href]", passed: false, code: true, note: "Missing" },
      { label: "Heading", passed: true }
    ]);
  });

  it("is empty when only invalid checks arrive", () => {
    expect(readStepDetail({ checks: [{ label: 1, passed: true }] })).toBeUndefined();
  });
});

describe("contracts/step-detail.json", () => {
  const contract = JSON.parse(
    readFileSync(new URL("../../../../contracts/step-detail.json", import.meta.url), "utf8")
  ) as { cases: { name: string; detail: unknown; expected: unknown }[] };

  it.each(contract.cases.map((c) => [c.name, c] as const))("%s", (_name, c) => {
    const detail = readStepDetail(c.detail);
    expect(detail).toBeDefined();
    expect(decideStepDetail(detail as StepDetailView)).toEqual(c.expected);
  });
});

describe("readStepDetail lists", () => {
  const list = {
    records: [
      {
        title: "seed-list.pdf",
        url: "https://garden.example/seed-list.pdf",
        site: "garden.example"
      }
    ],
    rawLabel: "Show raw output"
  };

  it("drops a fact the list already shows as title or address", () => {
    const detail = readStepDetail({
      list,
      facts: [
        { label: "Address", value: "https://garden.example/seed-list.pdf" },
        { label: "Name", value: "seed-list.pdf" },
        { label: "Size", value: "12 KB" }
      ]
    });
    expect(detail?.facts).toEqual([{ label: "Size", value: "12 KB" }]);
    expect(
      readStepDetail({ list, facts: [{ label: "Name", value: "seed-list.pdf" }] })?.facts
    ).toBeUndefined();
  });

  it("keeps research findings, dropping blank and non-string lines", () => {
    expect(readStepDetail({ findings: ["A heap needs layers.", "", 3] })?.findings).toEqual([
      "A heap needs layers."
    ]);
  });
});

describe("contracts/legacy-session-backfill.json", () => {
  const fixture = JSON.parse(
    readFileSync(
      new URL("../../../../contracts/legacy-session-backfill.json", import.meta.url),
      "utf8"
    )
  ) as { migrated: unknown[] };
  const rows = fixture.migrated.flatMap((raw) => readChatMessage(raw) ?? []);
  const row = (id: string) => rows.find((entry) => entry.id === id);

  it("shows an old chat's web rows from the typed detail the runtime restored", () => {
    expect(row("search")?.presentation?.detail?.list?.records.map((r) => r.site)).toEqual([
      "garden.example"
    ]);
    expect(row("fetch")?.presentation?.detail?.list).toBeUndefined();
    expect(row("fetch")?.presentation?.detail?.output?.preview).toContain("Layer green");
    expect(row("research")?.presentation?.detail?.list?.records[0]?.snippet).toBe(
      "Layer green and brown."
    );
  });

  it("gives a run rebuilt from old notices no agent type", () => {
    const run = row("n1")?.subAgentRun;
    expect(run?.name).toBe("Glyph");
    expect(run?.agentType).toBeUndefined();
    expect(run?.steps).toHaveLength(1);
  });
});
