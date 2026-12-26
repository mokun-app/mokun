import { describe, expect, it } from "vitest";

import { DISPLAY_LOCALES } from "../utils/display-locale.js";
import { localizeActionResult } from "../ipc/localized-state.js";
import { localizeDesignPackResult } from "./design-output-type-copy.js";
import { DESIGN_OUTPUT_TYPE_PRESENTATION } from "../tools/artifact/design-project.js";
import { DESIGN_OUTPUT_TYPES } from "../contracts/design-output-type.js";
import { readDesignPackCatalog } from "./design-pack.js";

const catalog = () => readDesignPackCatalog(null);

describe("design output-type copy", () => {
  it("serves every shipped language a distinct title and description for every type", () => {
    const base = catalog();
    for (const locale of DISPLAY_LOCALES.filter((entry) => entry !== "en")) {
      const localized = localizeDesignPackResult(base, locale) as typeof base;
      expect(localized.outputTypes.map((entry) => entry.id)).toEqual([...DESIGN_OUTPUT_TYPES]);
      for (const entry of localized.outputTypes) {
        const english = DESIGN_OUTPUT_TYPE_PRESENTATION[entry.id];
        expect(entry.title.trim(), `${locale}/${entry.id}`).not.toBe("");
        expect(entry.description.trim(), `${locale}/${entry.id}`).not.toBe("");
        expect(entry.description, `${locale}/${entry.id}`).not.toBe(english.description);
        expect(entry.icon).toBe(english.icon);
      }
    }
  });

  it("reads German tiles where English showed Slides and Mobile app", () => {
    const german = localizeActionResult("getDesignPack", catalog(), "de") as ReturnType<
      typeof catalog
    >;
    const byId = Object.fromEntries(german.outputTypes.map((entry) => [entry.id, entry]));
    expect(byId.deck).toMatchObject({ title: "Folien", skill: "", icon: "presentation-chart" });
    expect(byId.app_mockup?.title).toBe("Mobile App");
    expect(byId.auto?.description).toBe("Mokun wählt das Medium, das zu deinem Briefing passt.");
  });

  it("keeps the base language byte for byte and never changes the shared catalog", () => {
    const shared = catalog();
    expect(localizeActionResult("getDesignPack", shared, "en")).toBe(shared);
    expect(localizeActionResult("getDesignPack", shared, "ko")).toBe(shared);
    localizeActionResult("getDesignPack", shared, "ja");
    expect(shared.outputTypes.find((entry) => entry.id === "deck")?.title).toBe("Slides");
  });

  it("leaves other fields and unknown entries as they are", () => {
    const result = {
      available: true,
      templates: [{ id: "t", title: "Pitch" }],
      outputTypes: [{ id: "deck", title: "Slides" }, { id: "future_kind", title: "Future" }, "odd"]
    };
    const localized = localizeDesignPackResult(result, "fr") as typeof result;
    expect(localized.templates).toBe(result.templates);
    expect(localized.outputTypes[0]).toMatchObject({ id: "deck", title: "Présentation" });
    expect(localized.outputTypes[1]).toEqual({ id: "future_kind", title: "Future" });
    expect(localized.outputTypes[2]).toBe("odd");
    expect(localizeDesignPackResult("not a catalog", "fr")).toBe("not a catalog");
  });
});
