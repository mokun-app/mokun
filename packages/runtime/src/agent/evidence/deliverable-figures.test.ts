import { describe, expect, it } from "vitest";

import { buildFigureEvidence, inventedFigures } from "./deliverable-figures.js";

const plantBrief = `Landingpage für GießFix, eine App für Gießerinnerungen. Preis 3,99 € pro Monat, 7 Tage kostenlos testen, Start Frühjahr 2026. Kontakt hallo@giessfix.example. 4 Sprachen.`;
const libraryBrief = `Quartalsbericht Stadtbibliothek Q3. 12.400 Ausleihen (+8 % zum Vorquartal), 310 neue Mitglieder, Budget 18.000 € (Medienetat).`;

const plantPage = [
  "Nie wieder vergessen zu gießen",
  "7 Tage kostenlos testen",
  "1",
  "Pflanze hinzufügen",
  "2",
  "Standort wählen",
  "3",
  "Erinnerung erhalten",
  "3,99",
  "€",
  "pro Monat",
  "4 Sprachen",
  "Telefon: +49 30 1234567",
  "Musterstraße 12, 10115 Berlin",
  "Mo–Fr 9:00–17:00",
  "© 2026 GießFix",
  "hallo@giessfix.example"
];

describe("inventedFigures", () => {
  it("names social proof the brief never gave: counts, ratings, percentages, counters", () => {
    const evidence = buildFigureEvidence([plantBrief]);
    const units = [
      ...plantPage,
      "# Das sagen unsere Nutzer",
      "12.000+",
      "Pflanzenretter",
      "4,9",
      "aus 5 Sternen",
      "98 % sagen: Meine Pflanzen sehen besser aus",
      "500+ Gärtnereien",
      "25000"
    ];
    expect(inventedFigures(units, evidence)).toEqual(["12.000", "4,9", "98 %", "500+", "25000"]);
  });

  it("leaves the figures the brief gave, in any spelling, and ordinary page digits alone", () => {
    expect(inventedFigures(plantPage, buildFigureEvidence([plantBrief]))).toEqual([]);
    const evidence = buildFigureEvidence([libraryBrief]);
    expect(
      inventedFigures(
        [
          "# 1. Überblick",
          "12400 Ausleihen",
          "8%",
          "18k €",
          "# 2.1 Budget",
          "Medienetat: 18.000 €",
          "310 neue Mitglieder",
          "Stand: 01.11.2026, 14:30 Uhr",
          "Servicetelefon 07541 998877",
          "Seite 12"
        ],
        evidence
      )
    ).toEqual([]);
  });

  it("names the library report's invented totals beside the real ones, including rounded variants", () => {
    const evidence = buildFigureEvidence([libraryBrief]);
    expect(
      inventedFigures(
        [
          "Besuche gesamt",
          "ca. 18.500",
          "Veranstaltungen",
          "14",
          "Besucher",
          "600",
          "Rund 12.500 Ausleihen (+9 %), Budget 19.000 €",
          "Ausleihen",
          "12.400"
        ],
        evidence
      )
    ).toEqual(["18.500", "14", "600", "12.500", "+9 %", "19.000 €"]);
  });

  it("accepts one step from the user's figures: totals, percentages, line items, a year of a monthly price", () => {
    const quote = buildFigureEvidence([
      "Malerarbeiten: Wohnzimmer 28 m², Flur 9 m². Preis pro m² 14,50 €. Netto 2.400 €, MwSt 19 %."
    ]);
    expect(
      inventedFigures(
        ["406,00 €", "130,50 €", "536,50 €", "MwSt 19 %: 456,00 €", "Brutto 2.856,00 €"],
        quote
      )
    ).toEqual([]);
    const plans = buildFigureEvidence(["Plus $8 per month. Annual billing saves 20%."]);
    expect(inventedFigures(["$8 / month", "$76.80 / year"], plans)).toEqual([]);
    expect(inventedFigures(["$99 / month"], plans)).toEqual(["$99"]);
  });

  it("reads a bare decimal as a rating only where a rating stands", () => {
    const evidence = buildFigureEvidence(["Kaffee-Abo für 14 € im Monat."]);
    expect(inventedFigures(["Version 2.4", "WCAG 2.1 AA", "iOS 17.2"], evidence)).toEqual([]);
    expect(inventedFigures(["4,9"], evidence)).toEqual(["4,9"]);
    expect(inventedFigures(["Note: 4,7 / 5"], evidence)).toEqual(["4,7"]);
    expect(inventedFigures(["★ 4,8"], evidence)).toEqual(["4,8"]);
  });

  it("does not take list, step or section numbers, codes or years for figures", () => {
    const evidence = buildFigureEvidence(["Ein Projektplan für sechs Monate."]);
    expect(
      inventedFigures(
        [
          "# 1. Rahmen",
          "# 2.1 Konzept",
          "3.2 Ergebnisse im Überblick",
          "01",
          "02",
          "03",
          "10",
          "11",
          "12",
          "Seit 2012",
          "DE12 3456 7890 1234 5678 90",
          "+49 (0) 30 1234567",
          "0341 5550123",
          "https://api.example.com/v1/items?limit=5000",
          "10115 Berlin"
        ],
        evidence
      )
    ).toEqual([]);
  });

  it("keeps grouped thousands apart from phone-like digit runs", () => {
    const evidence = buildFigureEvidence(["Wir haben Kunden."]);
    expect(inventedFigures(["1.234.567 Nutzer", "12 000 Downloads"], evidence)).toEqual([
      "1.234.567",
      "12 000"
    ]);
  });

  it("reads the plus count and the SI multiplier", () => {
    const evidence = buildFigureEvidence(["Kaffee-Abo."]);
    expect(inventedFigures(["10k+ Bewertungen", "1M+ Tassen", "5+ Sorten"], evidence)).toEqual([
      "10k+",
      "1M+"
    ]);
  });

  it("is language-neutral: Japanese, French and Arabic digits", () => {
    expect(
      inventedFigures(
        ["月額 980円 / 初月無料", "会員数 12,000人", "満足度 98%"],
        buildFigureEvidence(["月額プランは980円、初月無料。"])
      )
    ).toEqual(["12,000", "98 %"]);
    expect(
      inventedFigures(
        ["Baguette 1,20 €", "Note clients :", "4,9", "/5"],
        buildFigureEvidence(["Baguette 1,20 €, croissant 1,10 €."])
      )
    ).toEqual(["4,9"]);
    expect(
      inventedFigures(
        ["السعر ٣٩ ريالاً", "أكثر من 50,000 مستخدم"],
        buildFigureEvidence(["السعر ٣٩ ريالاً شهرياً"])
      )
    ).toEqual(["50,000"]);
  });

  it("returns nothing for a text without figures", () => {
    expect(inventedFigures(["Willkommen"], buildFigureEvidence([]))).toEqual([]);
  });
});
