import { describe, expect, it } from "vitest";

import type { ContrastiveEmbedFn } from "../../embeddings/contrastive-match.js";
import {
  DELIVERABLE_FAMILY_ANTI,
  DELIVERABLE_FAMILY_EXAMPLES,
  deliverableFamilyTool,
  deliverableGateFamily,
  formatDeliverableRoutingNote,
  resolveDeliverableFamily
} from "./task-harness-deliverable-view.js";

/**
 * Stand-in for EmbeddingGemma: each prototype and anti-example gets its own
 * axis; a query borrows the axis of the prototype or anti-example it names.
 */
const ALL = [
  ...DELIVERABLE_FAMILY_EXAMPLES.map((example) => example.text),
  ...DELIVERABLE_FAMILY_ANTI
];
const exampleOf = (label: string): string =>
  DELIVERABLE_FAMILY_EXAMPLES.find((example) => example.label === label)!.text;
const QUERIES: Record<string, string> = {
  "Bau mir eine Seite für meinen Hundesalon": exampleOf("page"),
  "Untersuche den Wohnungsmarkt und schreib einen Bericht": exampleOf("report"),
  "Mach mir ein Unternehmens-Dashboard für Q3": DELIVERABLE_FAMILY_EXAMPLES[1]!.text,
  ワークショップのホワイトボードを用意して: DELIVERABLE_FAMILY_EXAMPLES[15]!.text,
  "Schreib mir einen Word-Bericht über die Kosten": DELIVERABLE_FAMILY_ANTI[0]!
};
const embed: ContrastiveEmbedFn = async (texts) =>
  texts.map((text) => {
    const index = ALL.indexOf(QUERIES[text] ?? text);
    return ALL.map((_, i) => (i === index ? 1 : 0.01));
  });

describe("deliverable family view", () => {
  it("names the family a request reads as, in any language", async () => {
    expect(
      await resolveDeliverableFamily("Mach mir ein Unternehmens-Dashboard für Q3", embed)
    ).toBe("dashboard");
    expect(await resolveDeliverableFamily("ワークショップのホワイトボードを用意して", embed)).toBe(
      "whiteboard"
    );
  });

  it("stays silent on other outputs and without an embedder", async () => {
    expect(
      await resolveDeliverableFamily("Schreib mir einen Word-Bericht über die Kosten", embed)
    ).toBeUndefined();
    expect(await resolveDeliverableFamily("Mach mir ein Dashboard", undefined)).toBeUndefined();
  });

  it("routes only to a tool on this request, never to the runner-up", async () => {
    const dashboard = "Mach mir ein Unternehmens-Dashboard für Q3";
    expect(await resolveDeliverableFamily(dashboard, embed, new Set(["get_artifact_craft"]))).toBe(
      "dashboard"
    );
    // A surface without the winner's entry (a design website, the companion)
    // has no family — the whiteboard renderer on the wire does not inherit it.
    expect(
      await resolveDeliverableFamily(dashboard, embed, new Set(["create_whiteboard_artifact"]))
    ).toBeUndefined();
    let calls = 0;
    const counting: ContrastiveEmbedFn = async (texts) => {
      calls += 1;
      return embed(texts);
    };
    expect(
      await resolveDeliverableFamily(dashboard, counting, new Set(["workspace_create"]))
    ).toBeUndefined();
    expect(calls).toBe(0);
  });

  it("writes the hint from the composer catalog as a hint, not a command", () => {
    const note = formatDeliverableRoutingNote("dashboard")!;
    expect(note).toContain("[MOKUN ARTIFACT ROUTING]");
    expect(note).toContain("Preferred tool: get_artifact_craft");
    expect(note).toContain('family "dashboard"');
    expect(note).toContain("override");
    for (const family of ["dashboard", "planner", "tracker"] as const) {
      expect(formatDeliverableRoutingNote(family), family).not.toMatch(
        /create_(dashboard|planner|tracker)_artifact/
      );
    }
    expect(formatDeliverableRoutingNote("whiteboard")).toContain("create_whiteboard_artifact");
  });

  it("routes a designed page or a sourced report to the craft entry, in any language", async () => {
    const offered = new Set(["get_artifact_craft", "create_artifact"]);
    expect(
      await resolveDeliverableFamily("Bau mir eine Seite für meinen Hundesalon", embed, offered)
    ).toBe("page");
    expect(
      await resolveDeliverableFamily(
        "Untersuche den Wohnungsmarkt und schreib einen Bericht",
        embed,
        offered
      )
    ).toBe("report");
  });

  it("names the craft entry only where it is offered", async () => {
    const message = "Bau mir eine Seite für meinen Hundesalon";
    expect(
      await resolveDeliverableFamily(message, embed, new Set(["create_artifact"]))
    ).toBeUndefined();
    expect(deliverableFamilyTool("page")).toBe("get_artifact_craft");
    expect(deliverableFamilyTool("report")).toBe("get_artifact_craft");
  });

  it("asks a designed-page family for a clear lead over the anti-examples, the others for none", async () => {
    const page = exampleOf("page");
    const dashboard = exampleOf("dashboard");
    const anti = DELIVERABLE_FAMILY_ANTI[0]!;
    // A query between a prototype and an anti-example: ahead by a hair.
    const documents = (texts: string[]) =>
      texts.map((text) => ALL.map((_, i) => (i === ALL.indexOf(text) ? 1 : 0.01)));
    const between =
      (family: string): ContrastiveEmbedFn =>
      async (texts, kind) =>
        kind === "document"
          ? documents(texts)
          : texts.map(() => {
              const vector = ALL.map(() => 0.01);
              vector[ALL.indexOf(family === "page" ? page : dashboard)] = 0.72;
              vector[ALL.indexOf(anti)] = 0.7;
              return vector;
            });
    expect(
      await resolveDeliverableFamily("Ein Satz zwischen den Polen", between("dashboard"))
    ).toBe("dashboard");
    expect(
      await resolveDeliverableFamily("Ein anderer Satz zwischen den Polen", between("page"))
    ).toBeUndefined();
  });

  it("keeps the page-family hints out of the Done gate and writes them as hints", () => {
    for (const family of ["page", "report", "dashboard", "planner", "tracker"] as const) {
      expect(deliverableGateFamily(family), family).toBeUndefined();
    }
    expect(deliverableGateFamily("whiteboard")).toBe("whiteboard");
    const page = formatDeliverableRoutingNote("page")!;
    expect(page).toContain("Preferred tool: get_artifact_craft");
    expect(page).toContain("override");
    expect(formatDeliverableRoutingNote("report")).toContain("get_artifact_craft");
  });
});
