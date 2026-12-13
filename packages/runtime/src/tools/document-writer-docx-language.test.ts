import { writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { buildDocx } from "./document-writer.js";
import { docxLanguageDefaults } from "./document-writer-docx-language.js";

async function stylesXml(buffer: Buffer): Promise<string> {
  const dir = await makeTempDir("mokun-docx-lang-");
  const file = path.join(dir, "doc.docx");
  await writeFile(file, buffer);
  return execFileSync("unzip", ["-p", file, "word/styles.xml"], { encoding: "utf8" });
}

describe("docx language defaults", () => {
  it("lays an Arabic report out right-to-left", async () => {
    const spec = {
      title: "تقرير التكاليف",
      blocks: [
        { heading: "الملخص", level: 1 },
        { paragraph: "بلغت تكاليف الترخيص في عام 2025 ما مجموعه 13800 يورو." }
      ]
    };
    expect(docxLanguageDefaults(spec)).toEqual({
      paragraph: { bidirectional: true },
      run: { language: { bidirectional: "ar" }, rightToLeft: true }
    });
    const xml = await stylesXml(await buildDocx(spec));
    expect(xml).toContain("<w:bidi");
    expect(xml).toContain("<w:rtl");
  });

  it("sets the East Asian language for Japanese and the proofing language otherwise", () => {
    expect(
      docxLanguageDefaults({
        blocks: [{ paragraph: "2025年のライセンス費用は13,800ユーロでした。" }]
      })?.run?.language
    ).toEqual({ eastAsia: "ja" });
    expect(
      docxLanguageDefaults({
        blocks: [
          {
            paragraph:
              "Les coûts de licence pour 2025 s'élevaient à 13 800 euros, selon le contrat."
          }
        ]
      })?.run?.language
    ).toEqual({ value: "fr" });
  });

  it("leaves the defaults alone without prose", () => {
    expect(docxLanguageDefaults({ blocks: [{ paragraph: "13800" }] })).toBeUndefined();
  });
});
