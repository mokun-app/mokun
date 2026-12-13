import { describe, expect, it } from "vitest";

import { buildEvidencePassages, usableFactor } from "./numeric-derivation.js";
import { formatFolderLocalizationBlock } from "../code-localization.js";
import {
  FOLDER_INDEX_MARKER,
  collectSubmitDocumentEvidence,
  evidenceValues,
  extractClaimNumbers,
  numberCandidates,
  unbackedClaims,
  unverifiedClaims
} from "./numeric-claims.js";

describe("numeric claims", () => {
  it("reads a grouped figure with a zero tail whole: 19.000 is never 19", () => {
    const evidence = evidenceValues(["Preis 29 € und 10 Nutzer, 14 Tage Test"]);
    const passages = buildEvidencePassages(["Preis 29 € und 10 Nutzer, 14 Tage Test"]);
    // 29 - 10 = 19 is one step away; 19.000 is not.
    expect(unverifiedClaims("Umsatz 19.000 €", evidence, passages)).toEqual(["19.000 €"]);
    expect(unverifiedClaims("Aufpreis 19 €", evidence, passages)).toEqual([]);
  });

  it("reads 5k / 1.2M in the evidence as the thousands and millions they abbreviate", () => {
    const evidence = evidenceValues([
      "Ich habe ungefähr 5k Nutzer und 1.2M Aufrufe, Budget 18k Euro"
    ]);
    expect(unverifiedClaims("5.000 Nutzer, 1.200.000 Aufrufe, 18.000 €", evidence)).toEqual([]);
    expect(unverifiedClaims("6.000 Nutzer", evidence)).toEqual(["6.000"]);
  });

  it("accepts a product or quotient of backed figures only when asked (line totals of a deliverable)", () => {
    const text = "Wohnzimmer 28 m², Flur 9 m². Preis pro m² 14,50 €.";
    const evidence = evidenceValues([text]);
    const claims = extractClaimNumbers("Wohnzimmer 406,00 €, Flur 130,50 €");
    expect(unbackedClaims(claims, "", evidence, buildEvidencePassages([text]))).toEqual([
      "406,00 €",
      "130,50 €"
    ]);
    const factors = buildEvidencePassages([text], usableFactor);
    expect(unbackedClaims(claims, "", evidence, factors, true)).toEqual([]);
    expect(
      unbackedClaims(extractClaimNumbers("Flur 131,50 €"), "", evidence, factors, true)
    ).toEqual(["131,50 €"]);
  });

  it("extracts amounts, percents and large values; ignores years, dates and small counts", () => {
    const claims = extractClaimNumbers(
      "Die Lizenzkosten 2025 betragen 13.800 € (19 %), am 31.03.2025 geprüft; 3 Dateien, Summe 20500."
    ).map((c) => c.raw);
    expect(claims).toEqual(["13.800 €", "19 %", "20500"]);
  });

  it("backs claims with tool values across spellings", () => {
    const evidence = evidenceValues([
      "| 5 | Lizenzkosten | 12,500.00 € | 13,800.00 € | 19% |",
      '{"result": 20500, "share": 0.19}'
    ]);
    expect(
      unverifiedClaims("Lizenzen: 13.800 € bzw. 13,800 EUR; Anteil 19 %; Summe 20.500", evidence)
    ).toEqual([]);
    expect(unverifiedClaims("Lizenzen 2025: 13.900 €, Anteil 21 %", evidence)).toEqual([
      "13.900 €",
      "21 %"
    ]);
  });

  it("backs a figure shown coarser than a tool value, only by dropping decimals", () => {
    const evidence = evidenceValues([
      "Lebensmittel: 5012.00 € (12 Buch., Ø 417.67 €)",
      '{"2026-01": -1516.78, "2026-07": -1826.07, "basic": 7.99, "rows": 86, "total": 1487000}'
    ]);
    // Rounded at the precision the answer shows: no correction note for these.
    expect(
      unverifiedClaims("Ø Lebensmittel 418 €, Januar 1.517 €, Juli 1.826 €", evidence)
    ).toEqual([]);
    // A wrong factor, the same precision with another value, a scale step: still open.
    expect(
      unverifiedClaims("Basic 9 Monate: 71,92 €; Ø 417,60 €; Volumen 1,5 Mio. €", evidence)
    ).toEqual(["71,92 €", "417,60 €", "1,5"]);
  });

  it("reads CJK numeral multipliers and any currency sign", () => {
    const evidence = evidenceValues(['{"revenue": 150000000, "units": 12000, "price_inr": 2400}']);
    expect(unverifiedClaims("売上は1.5億円、販売数は1.2万台。", evidence)).toEqual([]);
    expect(unverifiedClaims("매출 1.5억 원", evidence)).toEqual([]);
    expect(unverifiedClaims("Price: 2,400 ₹", evidence)).toEqual([]);
    expect(unverifiedClaims("売上は1.6億円。", evidence)).toEqual(["1.6"]);
    // A source that writes the numeral itself still backs the same spelling.
    expect(unverifiedClaims("約1.5億円", evidenceValues(["売上: 1.5億円"]))).toEqual([]);
  });

  it("accepts arithmetic of figures the answer states and backs, never of arbitrary evidence numbers", () => {
    const evidence = evidenceValues([
      "| 5 | Lizenzkosten | 12,500.00 € | 13,800.00 € |",
      "Wartung 4.100 4.350"
    ]);
    // Live eval 2026-10-01: a correct difference and percent change were discarded as invented.
    expect(
      unverifiedClaims(
        "2025: 13.800 € (2024: 12.500 €), also ein Anstieg um 1.300 € (+10,4 %).",
        evidence
      )
    ).toEqual([]);
    expect(
      unverifiedClaims("Lizenzen 13.800 € und Wartung 4.350 € — zusammen 18.150 €.", evidence)
    ).toEqual([]);
    // Not derivable from the stated figures (wrong rounding, invented total, unstated operand).
    expect(
      unverifiedClaims("2025: 13.800 € (2024: 12.500 €), ein Anstieg um 11,4 %.", evidence)
    ).toEqual(["11,4 %"]);
    expect(
      unverifiedClaims("Lizenzen 13.800 € und Wartung 4.350 € — zusammen 19.000 €.", evidence)
    ).toEqual(["19.000 €"]);
    expect(unverifiedClaims("Lizenzen 13.800 € — 9.700 € mehr als die Wartung.", evidence)).toEqual(
      ["9.700 €"]
    );
  });

  it("accepts the total of all amounts the answer lists (fan-out over many files)", () => {
    const amounts = Array.from({ length: 24 }, (_, i) => 250 + 37 * i);
    const evidence = evidenceValues(
      amounts.map(
        (a) => `Gesamtbetrag: ${a.toLocaleString("de-DE", { minimumFractionDigits: 2 })} EUR`
      )
    );
    const table = amounts
      .map((a, i) => `| ${i + 1} | ${a.toLocaleString("de-DE", { minimumFractionDigits: 2 })} € |`)
      .join("\n");
    expect(unverifiedClaims(`Die Summe beträgt **16.212,00 EUR**.\n\n${table}`, evidence)).toEqual(
      []
    );
    expect(unverifiedClaims(`Die Summe beträgt **16.300,00 EUR**.\n\n${table}`, evidence)).toEqual([
      "16.300,00 EUR"
    ]);
  });

  it("collects evidence from the whole conversation and notes document tools of this submit", () => {
    const history = [
      { role: "user", content: "alt" },
      { role: "tool", tool_call_id: "x", content: "99999" },
      { role: "user", content: "Finde die Lizenzkosten" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          { id: "c1", type: "function", function: { name: "workspace_search", arguments: "{}" } }
        ]
      },
      { role: "tool", tool_call_id: "c1", content: "Lizenzen.xlsx#Kosten!A5:F5  2025: 13,800.00 €" }
    ] as never;
    const evidence = collectSubmitDocumentEvidence(history);
    expect(evidence.documentToolsRan).toBe(true);
    expect(unverifiedClaims("13.800 €", evidence.values)).toEqual([]);
    expect(unverifiedClaims("99.999 €", evidence.values)).toEqual([]);
    expect(unverifiedClaims("77.777 €", evidence.values)).toEqual(["77.777 €"]);
  });

  it("keeps earlier turns' tool results as evidence, while document tools stay per submit", () => {
    const read = (id: string, file: string, out: string) => [
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id,
            type: "function",
            function: { name: "workspace_read", arguments: JSON.stringify({ path: file }) }
          }
        ]
      },
      { role: "tool", tool_call_id: id, content: out }
    ];
    const history = [
      { role: "user", content: "Lies a.xlsx" },
      ...read("c1", "a.xlsx", "Summe 48.250 EUR, Rest 31.900 EUR"),
      { role: "assistant", content: "Summe 48.250 EUR." },
      { role: "user", content: "Vergleiche mit b.xlsx" },
      ...read("c2", "b.xlsx", "Summe 51.000 EUR")
    ] as never[];
    const evidence = collectSubmitDocumentEvidence(history);
    expect(evidence.documentToolsRan).toBe(true);
    expect(evidence.toolResults).toBe(1);
    expect(
      unverifiedClaims(
        "a: 48.250 EUR, 31.900 EUR; b: 51.000 EUR",
        evidence.values,
        evidence.passages
      )
    ).toEqual([]);
    expect(unverifiedClaims("b: 77.123 EUR", evidence.values, evidence.passages)).toEqual([
      "77.123 EUR"
    ]);
    const noTools = collectSubmitDocumentEvidence([
      ...history.slice(0, 4),
      { role: "user", content: "Danke, und was heißt das?" }
    ] as never[]);
    expect(noTools.documentToolsRan).toBe(false);
  });

  it("does not count reading back the page this request wrote as document evidence", () => {
    const call = (id: string, name: string, args: object) => ({
      role: "assistant",
      content: "",
      tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }]
    });
    const wrote = [
      { role: "user", content: "Baue eine Landingpage für die Werkstatt Speichenrad" },
      call("w1", "create_artifact", {
        path: "speichenrad/index.html",
        content: "<h1>ab 49 €</h1>"
      }),
      {
        role: "tool",
        tool_call_id: "w1",
        content: JSON.stringify({
          success: true,
          writtenPaths: ["artifacts/speichenrad/index.html"]
        })
      },
      call("r1", "workspace_read", { path: "artifacts/speichenrad/index.html", offset: 1 }),
      { role: "tool", tool_call_id: "r1", content: "1: <h1>ab 49 €</h1>" },
      call("s1", "workspace_search", { path: "artifacts/speichenrad/index.html", query: "€" }),
      { role: "tool", tool_call_id: "s1", content: "1: <h1>ab 49 €</h1>" }
    ] as never[];
    expect(collectSubmitDocumentEvidence(wrote).documentToolsRan).toBe(false);

    const alsoForeign = [
      ...wrote,
      call("r2", "workspace_read", { paths: ["artifacts/speichenrad/index.html", "preise.csv"] }),
      { role: "tool", tool_call_id: "r2", content: "Inspektion;49" }
    ] as never[];
    expect(collectSubmitDocumentEvidence(alsoForeign).documentToolsRan).toBe(true);

    const folderWide = [
      ...wrote,
      call("s2", "workspace_search", { query: "Preis" }),
      { role: "tool", tool_call_id: "s2", content: "preise.csv:2 Inspektion;49" }
    ] as never[];
    expect(collectSubmitDocumentEvidence(folderWide).documentToolsRan).toBe(true);
  });

  it("reads Swiss apostrophe grouping and any decimal-digit script", () => {
    const evidence = evidenceValues([
      "Total CHF 1'234.50",
      "المبلغ ١٢٬٣٤٥ ريال",
      "合計 ９８７６ 円"
    ]);
    expect(unverifiedClaims("Total: 1.234,50 CHF", evidence)).toEqual([]);
    expect(unverifiedClaims("Betrag 12.345 €", evidence)).toEqual([]);
    expect(unverifiedClaims("Summe 9876 €", evidence)).toEqual([]);
    expect(unverifiedClaims("المجموع ١٢٬٣٤٥ €", evidenceValues(["12,345"]))).toEqual([]);
    expect(numberCandidates("1'234.50")).toContain("1234.5");
  });

  it("blanks a day and month without a year, but not a decimal figure", () => {
    expect(extractClaimNumbers("Vergabe am 15.10. — Angebot 2.590 €").map((c) => c.raw)).toEqual([
      "2.590 €"
    ]);
    expect(extractClaimNumbers("Kurs 12.50.").map((c) => c.raw)).toEqual(["12.50"]);
  });

  it("reads CSV cells, credits and the user's own figures as evidence", () => {
    const history = [
      { role: "user", content: "Deals: Alpha 48.000 €, Beta 31.500 €" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          { id: "c1", type: "function", function: { name: "workspace_read", arguments: "{}" } }
        ]
      },
      {
        role: "tool",
        tool_call_id: "c1",
        content: "1: Monat,Umsatz,Kosten\n2: Januar,12000,8000\nB-1043;Gutschrift;-150,00"
      }
    ] as never;
    const evidence = collectSubmitDocumentEvidence(history);
    expect(
      unverifiedClaims(
        "Alpha 48.000 €, Beta 31.500 €, Januar 12.000 € Umsatz bei 8.000 € Kosten, Gutschrift 150,00 €",
        evidence.values
      )
    ).toEqual([]);
  });

  it("derives one step from figures of one tool-result passage", () => {
    const texts = [
      "Listenpreis 3.000 EUR netto im Jahr. Wir gewähren 15 % Rabatt darauf.",
      "Wartungspauschale: 2.300,00 EUR netto pro Jahr\nEinrichtung (einmalig): 400,00 EUR netto\nGueltig bis: 31.03.2026",
      "Hardware 6.900 €\n\n\nLizenzen 15.180 €"
    ];
    const values = evidenceValues(texts);
    const passages = buildEvidencePassages(texts);
    // Live eval 2026-10-06: totals the offers never print were flagged and the revision talked to the gate.
    expect(
      unverifiedClaims(
        "Datenhafen 2.550 € nach Rabatt, Rechenwerk 2.700 € inkl. Einrichtung.",
        values,
        passages
      )
    ).toEqual([]);
    expect(
      unverifiedClaims(
        "Rabatt: 85 % des Listenpreises bzw. Faktor 0,85 auf 3.000 €.",
        values,
        passages
      )
    ).toEqual([]);
    // Figures of different passages or texts are not combined; a near miss stays a miss.
    expect(
      unverifiedClaims(
        "Hardware und Lizenzen zusammen 22.080 €; Rechenwerk 2.710 €.",
        values,
        passages
      )
    ).toEqual(["22.080 €", "2.710 €"]);
  });

  it("accepts figures computed on the answer's own line and products it writes out, chained", () => {
    const values = evidenceValues([
      "Monatspauschale: 215,00 EUR netto",
      "Einrichtung (einmalig): 150,00 EUR netto"
    ]);
    expect(
      unverifiedClaims("| Datenhafen | 215 €/Monat × 12 = 2.580 € | + 150 € | = 2.730 € |", values)
    ).toEqual([]);
    expect(unverifiedClaims("| Datenhafen | 215 € × 12 = 2.580 € | 2.740 € |", values)).toEqual([
      "2.740 €"
    ]);
    // A count without a written multiplication is not an operand.
    expect(
      unverifiedClaims(
        "Datenhafen kostet im ersten Jahr 2.730 € (215 € im Monat, 150 € Einrichtung).",
        values
      )
    ).toEqual(["2.730 €"]);
  });

  it("reads a figure as written: a 3-digit group is never a decimal twin", () => {
    // 15.18 × 1.1 ≈ 17 once covered any "17.xyz €" — invented figures passed 12 % of the time.
    const values = evidenceValues(["Lizenzen 2026: 15,180 € (+10 %)"]);
    expect(unverifiedClaims("Lizenzen 2026: 15.180 € (+10 %), danach 17.153 €.", values)).toEqual([
      "17.153 €"
    ]);
    expect(unverifiedClaims("Lizenzen 2026: 15.180 € (+10 %), danach 16.698 €.", values)).toEqual(
      []
    );
  });
});

describe("folder match of the current request", () => {
  const block = formatFolderLocalizationBlock(
    [
      {
        path: "/ws/Lizenzen.xlsx",
        ref: "Kosten!A5",
        text: "Lizenzkosten 13.800",
        score: 1
      } as never
    ],
    "/ws",
    new Set()
  );

  it("reads the pre-localization block the folder index writes", () => {
    expect(block.startsWith(FOLDER_INDEX_MARKER)).toBe(true);
    const evidence = collectSubmitDocumentEvidence(
      [
        { role: "user", content: "Wie hoch waren die Lizenzkosten 2025?" },
        { role: "system", content: block }
      ],
      "chat"
    );
    expect(evidence.folderFiles).toEqual(["Lizenzen.xlsx"]);
    expect(evidence.toolResults).toBe(0);
  });

  it("counts only this request's block", () => {
    const evidence = collectSubmitDocumentEvidence(
      [
        { role: "user", content: "Erste Frage" },
        { role: "system", content: block },
        { role: "user", content: "Hallo!" }
      ],
      "chat"
    );
    expect(evidence.folderFiles).toEqual([]);
  });
});
