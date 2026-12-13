import { describe, expect, it } from "vitest";
import { guessDocumentLanguages } from "./pdf.js";
import { scriptForLanguages } from "../ocr/ppocr.js";

describe("guessDocumentLanguages", () => {
  it("names the text layer's language in any script", () => {
    // A Japanese report quoting English references used to yield ["en","de"].
    const ja = "本報告書は認証フローの改善について説明します。See the references and the appendix.";
    expect(guessDocumentLanguages(ja)).toEqual(["ja"]);
    expect(guessDocumentLanguages("Отчёт о работе серверов за квартал и планы на год")).toEqual([
      "ru"
    ]);
    expect(
      guessDocumentLanguages(
        "Le rapport décrit les améliorations du flux de connexion pour les clients"
      )
    ).toEqual(["fr"]);
    expect(guessDocumentLanguages("Der Bericht beschreibt die Änderungen für die Kunden")).toEqual([
      "de"
    ]);
  });

  it("leaves the engine on auto-detect when the text gives no evidence", () => {
    expect(guessDocumentLanguages("")).toEqual([]);
    expect(guessDocumentLanguages("2024 — 17 / 42")).toEqual([]);
  });

  it("routes the hint to the matching portable OCR script", () => {
    expect(scriptForLanguages(guessDocumentLanguages("Отчёт о работе серверов за квартал"))).toBe(
      "eslav"
    );
  });
});
