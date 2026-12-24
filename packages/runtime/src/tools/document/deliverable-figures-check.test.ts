import { writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { parseDocxSpec } from "../document-block-parse.js";
import { buildDocx } from "../document-writer.js";
import {
  observedToolResultsFrom,
  runWithObservedToolResults
} from "../../utils/tool-call-context.js";
import {
  documentFigureUnits,
  formatInventedFigures,
  htmlFigureUnits,
  inventedPageFigures,
  observedFigureEvidence,
  officeFiguresWarning
} from "./deliverable-figures-check.js";

const brief =
  "Bau eine Seite für die Fahrradwerkstatt Kettenglück in Leipzig. Gegründet 2012. Inspektion ab 49 €, Reifenwechsel 15 €.";

type History = Parameters<typeof observedToolResultsFrom>[0];

function inConversation<T>(history: History, fn: () => T): T {
  return runWithObservedToolResults(() => observedToolResultsFrom(history), fn);
}

describe("htmlFigureUnits", () => {
  it("reads visible text only: no style, script, svg text or markup, headings marked", () => {
    const units = htmlFigureUnits(`<!doctype html><html><head><title>Kettenglück</title>
      <style>.a{width:50%;margin:12px}</style></head><body>
      <h1>Seit&nbsp;2012</h1><p class="x">Inspektion <b>ab 49 €</b></p>
      <svg><text>200.000 €</text></svg><script>const n = 12000; render("98 %");</script>
      <img alt="3.500 Räder" src="a.png"></body></html>`);
    expect(units).toEqual(["Kettenglück", "# Seit 2012", "Inspektion", "ab 49 €"]);
  });

  it("takes the target of a counter animation, not an animation duration", () => {
    const units = htmlFigureUnits(
      `<body><span class="count" data-target="25000">0</span><div data-duration="2000">Willkommen</div></body>`
    );
    expect(units).toContain("25000");
    expect(units).not.toContain("2000");
  });
});

describe("documentFigureUnits", () => {
  it("splits table rows into cells and drops anchors, separator rows and markers", () => {
    expect(
      documentFigureUnits([
        "## 2.1 Budget\nDer Etat beträgt 18.000 €.\n- 310 neue Mitglieder\n\n[table=1]\n| Kennzahl | Wert |\n| --- | --- |\n| Besucher | 600 |"
      ])
    ).toEqual([
      "## 2.1 Budget",
      "Der Etat beträgt 18.000 €.",
      "- 310 neue Mitglieder",
      "Kennzahl",
      "Wert",
      "Besucher",
      "600"
    ]);
  });
});

describe("observedFigureEvidence", () => {
  const history: History = [
    { role: "system", content: "Du bist Mokun. Limit 4000 Zeichen, 12.000+ Kunden als Beispiel." },
    { role: "user", content: brief },
    {
      role: "assistant",
      content: "",
      tool_calls: [
        { id: "c1", function: { name: "get_artifact_craft", arguments: "{}" } },
        { id: "c2", function: { name: "workspace_create", arguments: '{"path":"a.html"}' } },
        { id: "c3", function: { name: "workspace_read", arguments: '{"path":"preise.csv"}' } }
      ]
    },
    { role: "tool", tool_call_id: "c1", content: "Beispiel: 98 % zufrieden, 4,9 Sterne" },
    { role: "tool", tool_call_id: "c2", content: "Wrote 3.500 reparierte Räder to a.html" },
    { role: "tool", tool_call_id: "c3", content: "Bremsen einstellen;25 €" }
  ];

  it("counts what the user wrote and what read tools returned, never the system prompt, guidance or the model's own writes", () => {
    inConversation(history, () => {
      const evidence = observedFigureEvidence()!;
      expect(evidence.values.has("49")).toBe(true);
      expect(evidence.values.has("25")).toBe(true);
      expect(evidence.values.has("98")).toBe(false);
      expect(evidence.values.has("3500")).toBe(false);
      expect(evidence.values.has("12000")).toBe(false);
      expect(inventedPageFigures("<body><p>3.500 reparierte Räder</p><p>25 €</p></body>")).toEqual([
        "3.500"
      ]);
    });
  });

  it("claims nothing outside a run or when the user attached an image", () => {
    expect(observedFigureEvidence()).toBeNull();
    expect(inventedPageFigures("<body><p>3.500 Räder</p></body>")).toEqual([]);
    inConversation(
      [
        {
          role: "user",
          content: [
            { type: "text", text: "Baue die Seite nach dem Foto." },
            { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }
          ]
        }
      ],
      () => expect(observedFigureEvidence()).toBeNull()
    );
  });
});

describe("formatInventedFigures", () => {
  it("names the figures, caps the list and says what to do instead", () => {
    expect(formatInventedFigures([])).toBe("");
    const text = formatInventedFigures(Array.from({ length: 10 }, (_, i) => `${i + 1}.000 €`));
    expect(text).toContain("figures nobody gave: 1.000 €, 2.000 €");
    expect(text).toContain("(+2 more)");
    expect(text).toContain("bracketed label without digits");
  });
});

describe("officeFiguresWarning", () => {
  it("reads the written docx and names the totals the user never gave", async () => {
    const root = makeTempDirSync("mokun-figures-doc-");
    const spec = parseDocxSpec({
      title: "Quartalsbericht",
      blocks: [
        { type: "heading", level: 1, text: "Quartalsbericht Q3" },
        { type: "paragraph", text: "Es gab 12.400 Ausleihen (+8 %)." },
        {
          type: "table",
          table: {
            columns: ["Kennzahl", "Wert"],
            rows: [
              ["Ausleihen", "12.400"],
              ["Besuche gesamt", "18.500"],
              ["Veranstaltungen", "14"]
            ]
          }
        }
      ]
    });
    const file = path.join(root, "bericht.docx");
    writeFileSync(
      file,
      (await buildDocx(spec, { workspaceRoot: root, grants: [], warnings: [] }))!
    );
    const history: History = [
      { role: "user", content: "Quartalsbericht: 12.400 Ausleihen, +8 % zum Vorquartal." }
    ];
    const warning = await inConversation(history, () => officeFiguresWarning(file));
    expect(warning).toContain("Figures nobody gave: 18.500, 14");
    expect(warning).not.toContain("12.400");
    expect(await officeFiguresWarning(file)).toBe("");
  });
});
