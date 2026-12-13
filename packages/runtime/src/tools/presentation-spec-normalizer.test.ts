import { describe, expect, it } from "vitest";

import {
  normalizePresentationSpec,
  normalizePresentationSpecDetailed
} from "./presentation-spec-normalizer.js";

describe("normalizePresentationSpec", () => {
  it("accepts slides passed as a JSON-stringified array", () => {
    const spec = normalizePresentationSpec({
      title: "Dinos",
      slides: JSON.stringify([
        { layout: "title", title: "Dinosaurier" },
        { title: "Fakten", bullets: ["T-Rex hatte kräftige Kiefer", "Triceratops lebte in Herden"] }
      ])
    });

    expect(spec.slides).toHaveLength(2);
    expect(spec.slides[0]).toMatchObject({ layout: "title", title: "Dinosaurier" });
    expect(spec.slides[1]).toMatchObject({
      layout: "bullets",
      title: "Fakten",
      bullets: [{ text: "T-Rex hatte kräftige Kiefer" }, { text: "Triceratops lebte in Herden" }]
    });
  });

  it("repairs local-model layout markers embedded as malformed JSON strings", () => {
    const spec = normalizePresentationSpec({
      title: "Dinos",
      slides:
        '[{"layout: section","sectionNumber":"01","title":"Zeitreise"},{"layout: title-content","title":"Was sie waren","body":"Reptilien der Erdgeschichte"}]'
    });

    expect(spec.slides).toEqual([
      { layout: "section", sectionNumber: "01", title: "Zeitreise" },
      { layout: "title-content", title: "Was sie waren", body: "Reptilien der Erdgeschichte" }
    ]);
  });

  it("repairs malformed quote attribution fields without dropping the whole deck", () => {
    const spec = normalizePresentationSpec({
      title: "Dinos",
      slides:
        '[{"layout":"bullets","title":"Forschung","bullets":[{"text":"Nestfunde zeigen Sozialverhalten","icon":"\\U0001F9B4"}]},{"layout":"quote","title":"Danke!","quoteAttribution":"\\"Die Vögel sind lebende Dinosaurier\\" – Paläontologie heute"}]'
    });

    expect(spec.slides).toHaveLength(2);
    expect(spec.slides[0]).toMatchObject({
      layout: "bullets",
      bullets: [{ text: "Nestfunde zeigen Sozialverhalten", icon: "🦴" }]
    });
    expect(spec.slides[1]).toMatchObject({
      layout: "quote",
      quote: "Danke!",
      quoteAttribution: '"Die Vögel sind lebende Dinosaurier" – Paläontologie heute'
    });
  });

  it("infers layouts and normalizes common aliases", () => {
    const spec = normalizePresentationSpec({
      title: "Dinos",
      slides: [
        {
          title: "Vergleich",
          columnLeft: { heading: "Jura", bullets: ["Sauropoden"] },
          columnRight: { heading: "Kreide", bullets: ["T-Rex"] }
        },
        { title: "Fundorte", table: { columns: ["Ort", "Fossil"], rows: [["USA", "T-Rex"]] } },
        { title: "Zitat", noteAttribution: "Museum", body: "Fossilien erzählen Zeit." }
      ]
    });

    expect(spec.slides[0]).toMatchObject({
      layout: "two-column",
      columnLeft: { heading: "Jura", bullets: [{ text: "Sauropoden" }] }
    });
    expect(spec.slides[1]).toMatchObject({
      layout: "table",
      table: { columns: ["Ort", "Fossil"] }
    });
    expect(spec.slides[2]).toMatchObject({
      layout: "quote",
      quote: "Zitat",
      quoteAttribution: "Museum"
    });
  });

  it("hydrates sparse local-model decks and drops empty divider slides", () => {
    const spec = normalizePresentationSpec({
      title: "Dinosaurier Fakten",
      slides: [
        { layout: "title", subtitle: "Eine Reise durch das Mesozoikum" },
        { layout: "section" },
        {
          layout: "bullets",
          title: "Tyrannosaurus Rex",
          subtitle: "~12 m lang, kräftiger Biss, lebte in der späten Kreide",
          bullets: [{ text: "", icon: "🦖" }]
        },
        { layout: "table", title: "Vergleich" }
      ]
    });

    expect(spec.slides).toHaveLength(2);
    expect(spec.slides[0]).toMatchObject({
      layout: "title",
      title: "Dinosaurier Fakten",
      subtitle: "Eine Reise durch das Mesozoikum"
    });
    expect(spec.slides[1]).toMatchObject({
      layout: "bullets",
      title: "Tyrannosaurus Rex",
      bullets: [{ text: "~12 m lang, kräftiger Biss, lebte in der späten Kreide", icon: "🦖" }]
    });
  });

  it("reports dropped empty slides instead of silently omitting them", () => {
    const { spec, dropped } = normalizePresentationSpecDetailed({
      title: "Deck",
      slides: [
        { layout: "title", title: "Hello" },
        { layout: "section" },
        { layout: "title-content", title: "More", body: "Text" }
      ]
    });
    expect(spec.slides).toHaveLength(2);
    expect(
      dropped.some((item) => item.kind === "slide" && item.reason.includes("unrecoverable"))
    ).toBe(true);
  });

  it("keeps bullets layout when a dummy table is schema-filled on the same slide", () => {
    const { spec, ignored } = normalizePresentationSpecDetailed({
      title: "Deck",
      slides: [
        {
          layout: "bullets",
          title: "Fakten",
          bullets: ["T-Rex hatte kräftige Kiefer"],
          table: {
            columns: ["Spalte 1", "Spalte 2"],
            rows: [["Zelle 1", "Zelle 2"]],
            zebra: true
          }
        }
      ]
    });
    expect(spec.slides).toHaveLength(1);
    expect(spec.slides[0]).toMatchObject({
      layout: "bullets",
      title: "Fakten",
      bullets: [{ text: "T-Rex hatte kräftige Kiefer" }]
    });
    expect(spec.slides[0]?.table).toBeUndefined();
    expect(ignored[0]?.keys).toEqual(["table"]);
  });

  it("infers bullets over a dummy table when layout is omitted", () => {
    const spec = normalizePresentationSpec({
      title: "Deck",
      slides: [
        {
          title: "Fakten",
          bullets: ["T-Rex hatte kräftige Kiefer"],
          table: { columns: ["Spalte 1", "Spalte 2"], rows: [["Zelle 1", "Zelle 2"]] }
        }
      ]
    });
    expect(spec.slides[0]).toMatchObject({ layout: "bullets", title: "Fakten" });
    expect(spec.slides[0]?.table).toBeUndefined();
  });

  it("still infers table when the table is the only exclusive content", () => {
    const spec = normalizePresentationSpec({
      title: "Deck",
      slides: [
        { title: "Fundorte", table: { columns: ["Ort", "Fossil"], rows: [["USA", "T-Rex"]] } }
      ]
    });
    expect(spec.slides[0]).toMatchObject({
      layout: "table",
      table: { columns: ["Ort", "Fossil"] }
    });
  });
});
