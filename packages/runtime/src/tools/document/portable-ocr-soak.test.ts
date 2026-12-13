import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { EVIDENCE_DIFF_LOG_ENTRY } from "../../agent/evidence/diff-recorder.js";
import { projectStatePath } from "../../project-state/project-state-dir.js";
import { soakPortableOcr, wordAgreement } from "./portable-ocr-soak.js";

describe("portable OCR soak", () => {
  it("measures word agreement against the reference read", () => {
    expect(
      wordAgreement(
        "Rechnung Nr. 4711 Gesamtbetrag 2.450 EUR",
        "Rechnung Nr. 4711\nGesamtbetrag 2.450 EUR"
      )
    ).toBe(1);
    expect(
      wordAgreement(
        "Rechnung Nr. 4711 Gesamtbetrag 2.450 EUR",
        "Rechnunq Nr. 471l Gesamtbetrag 2.450 EUR"
      )
    ).toBeCloseTo(4 / 6);
    expect(wordAgreement("", "anything")).toBe(1);
  });

  it("logs only diverging pages, into the given log root, and never throws", async () => {
    const root = await makeTempDir("mokun-soak-");
    const reference = [
      { page: 1, text: "Die jährlichen Lizenzkosten betragen 13.800 Euro laut Vertrag." },
      { page: 2, text: "Wartungsvertrag Server Gesamtbetrag 2.450 EUR netto zahlbar." },
      { page: 3, text: "kurz" }
    ];
    await soakPortableOcr(root, "/x/Akte.pdf", reference, async (pages) => {
      expect(pages).toEqual([1, 2]); // pages with too few words are not judged
      return [
        { page: 1, text: reference[0]!.text, engine: "ppocr-latin" },
        { page: 2, text: "Wartunqsvertraq Serwer Gesamtbetraq", engine: "ppocr-latin" }
      ];
    });
    const log = readFileSync(projectStatePath(root, EVIDENCE_DIFF_LOG_ENTRY), "utf8");
    expect(log).toContain("[portable-ocr] /x/Akte.pdf p.2: ppocr-latin agrees on");
    expect(log).not.toContain("p.1");
    await soakPortableOcr(root, "/x/Kaputt.pdf", reference, async () => {
      throw new Error("no models");
    });
    expect(readFileSync(projectStatePath(root, EVIDENCE_DIFF_LOG_ENTRY), "utf8")).toContain(
      "/x/Kaputt.pdf: portable read failed (no models)"
    );
  });
});
