import { describe, expect, it } from "vitest";

import { unverifiedClaims } from "./numeric-claims.js";
import { collectSubmitDocumentEvidence } from "../orchestrator/submit-document-evidence.js";

type Turn = { call?: { name: string; args: Record<string, unknown> }; result?: string };

/** One user request, then each turn as an assistant tool call and its tool result. */
function conversation(turns: readonly Turn[], userContent: unknown = "Frage zu den Daten") {
  const history: unknown[] = [{ role: "user", content: userContent }];
  turns.forEach((turn, index) => {
    const id = `c${index}`;
    history.push({
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id,
          type: "function",
          function: {
            name: turn.call?.name ?? "run_analysis",
            arguments: JSON.stringify(turn.call?.args ?? {})
          }
        }
      ]
    });
    history.push({ role: "tool", tool_call_id: id, content: turn.result ?? "" });
  });
  return history as never;
}

function flagged(answer: string, turns: readonly Turn[], userContent?: unknown): string[] {
  const evidence = collectSubmitDocumentEvidence(conversation(turns, userContent));
  return unverifiedClaims(answer, evidence.values, evidence.passages);
}

describe("figures that are backed no matter how they are written", () => {
  it("reads a decimal comma and a decimal point as the same number", () => {
    const turns = [{ result: "Durchschnitt pro Monat: 95.88\nSumme: 1250.40" }];
    expect(flagged("Im Schnitt 95,88 € pro Monat, insgesamt 1.250,40 €.", turns)).toEqual([]);
  });

  it("accepts a figure that is the evidence value rounded to the precision it shows", () => {
    const turns = [{ result: "Bereinigter Betrag: 417.67" }];
    expect(flagged("Der Betrag liegt bei 418 €, also rund 418 € und 600 €.", turns)).toEqual([
      "600 €"
    ]);
    expect(flagged("Gerundet 417,7 € ergibt in der Summe 418 €.", turns)).toEqual([]);
  });

  it("accepts a figure in millions or megabytes whose digits are the evidence value scaled by 1000^k", () => {
    const population = [{ result: "Einwohner: 82211508" }];
    expect(flagged("Es leben rund 82,2 Mio. Menschen dort, Stand 82,2 Mio.", population)).toEqual(
      []
    );
    const bytes = [{ result: "size_bytes: 5,417,198" }];
    expect(flagged("Die Datei ist 5.4 MB groß, also 5.4 MB.", bytes)).toEqual([]);
    // A different mantissa is still a different figure.
    expect(flagged("Es leben rund 83,9 Mio. Menschen dort.", population)).toEqual(["83,9"]);
  });

  it("counts figures the model itself passed in a tool call of this conversation", () => {
    const turns: Turn[] = [
      {
        call: {
          name: "shell_exec",
          args: { command: "blender --python set.py", script: "roughness = 0.34\nsat = 1.45" }
        },
        result: "ok"
      }
    ];
    expect(flagged("Roughness steht auf 0,34 und die Sättigung auf 1,45.", turns)).toEqual([]);
    expect(flagged("Die Sättigung liegt bei 1,99.", turns)).toEqual(["1,99"]);
  });

  it("does not take figures from the content the model wrote into a file", () => {
    const turns: Turn[] = [
      {
        call: {
          name: "workspace_create",
          args: { path: "page.html", content: "<p>Spare 2.750 €</p>" }
        },
        result: "created page.html"
      },
      { call: { name: "workspace_read", args: { path: "data.csv" } }, result: "Posten;Preis\nA;40" }
    ];
    expect(flagged("Die Seite verspricht 2.750 € Ersparnis.", turns)).toEqual(["2.750 €"]);
  });

  it("does not take figures from a tool call that never named them", () => {
    const turns: Turn[] = [
      { call: { name: "workspace_read", args: { path: "a.csv" } }, result: "ok" }
    ];
    expect(flagged("Die Summe beträgt 12.345,67 €.", turns)).toEqual(["12.345,67 €"]);
  });
});

describe("figures that are still invented or computed wrongly are still flagged", () => {
  const spending = [
    {
      result: [
        "Monat;Ausgaben",
        "Januar;1200,50",
        "Februar;980,25",
        "März;1450,00",
        "Summe;3630,75"
      ].join("\n")
    }
  ];

  it("a wrong grand total", () => {
    expect(
      flagged("Die Gesamtausgaben betragen 3.830,75 €, davon 1.450,00 € im März.", spending)
    ).toEqual(["3.830,75 €"]);
  });

  it("a wrong average", () => {
    // 3630,75 / 3 = 1210,25
    expect(
      flagged("Im Schnitt gaben Sie 1.190,25 € pro Monat aus (Summe 3.630,75 €).", spending)
    ).toEqual(["1.190,25 €"]);
  });

  it("an invented saving", () => {
    expect(
      flagged("Mit Kündigung sparen Sie 500 € im Jahr, bei 3.630,75 € Gesamtausgaben.", spending)
    ).toEqual(["500 €"]);
  });

  it("an amortisation value computed in the head", () => {
    const loan = [{ result: "Darlehen 20000 EUR, Zins 4.5 %, Rate 372.55 EUR" }];
    // The balance after a year is neither a figure of the table nor one step from two of them.
    expect(
      flagged(
        "Nach 12 Raten beträgt die Restschuld 17.620 €, Rate 372,55 €, Darlehen 20.000 €.",
        loan
      )
    ).toEqual(["17.620 €"]);
  });
});

describe("figures read from an attached image", () => {
  const withImage = [
    { type: "text", text: "Was sagt das Diagramm?" },
    { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }
  ];

  it("marks the evidence of a conversation that carries an image", () => {
    const history = conversation([{ result: "ok" }], withImage);
    expect(collectSubmitDocumentEvidence(history).imageAttached).toBe(true);
    expect(collectSubmitDocumentEvidence(conversation([{ result: "ok" }])).imageAttached).toBe(
      false
    );
  });
});
