import { describe, expect, it } from "vitest";
import { buildToolPresentation } from "./build-tool-presentation.js";

describe("chat card tool steps", () => {
  it("suggest_followups carries the chips on its step", () => {
    const step = buildToolPresentation({
      toolName: "suggest_followups",
      args: { suggestions: ["Mehr dazu?", "mehr dazu?", "Und die Alternative?"] },
      phase: "completed"
    });
    expect(step.followUps).toEqual({ suggestions: ["Mehr dazu?", "Und die Alternative?"] });
    expect(step.icon).toBe("write");
    expect(step.places).toBeUndefined();
  });

  it("show_places carries the card and a title-bearing label", () => {
    const step = buildToolPresentation({
      toolName: "show_places",
      args: {
        title: "Cafés in Kreuzberg",
        region: "Berlin, Germany",
        places: [{ name: "Café Beispiel", address: "Musterstraße 1, 10999 Berlin" }]
      },
      phase: "completed"
    });
    expect(step.places?.places[0]?.searchQuery).toBe(
      "Café Beispiel, Musterstraße 1, 10999 Berlin, Germany"
    );
    expect(step.icon).toBe("search");
    expect(JSON.stringify(step)).toContain("Cafés in Kreuzberg");
    expect(step.followUps).toBeUndefined();
  });

  it("leaves the card off a call without usable content", () => {
    expect(
      buildToolPresentation({ toolName: "show_places", args: { places: [] }, phase: "completed" })
        .places
    ).toBeUndefined();
    expect(
      buildToolPresentation({
        toolName: "suggest_followups",
        args: { suggestions: [] },
        phase: "completed"
      }).followUps
    ).toBeUndefined();
  });
});
