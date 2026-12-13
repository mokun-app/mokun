import { createRequire } from "node:module";
import { existsSync } from "node:fs";

import { afterAll, describe, expect, it } from "vitest";

import { rasterizeSvg } from "../../browser-verify/render-export.js";
import { disposeAllWarmBrowsers } from "../../browser-verify/warm-session.js";
import { ppocrImage, ppocrModelDir } from "./ppocr.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false; // playwright not installed in this checkout
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

async function page(lines: string[]): Promise<Buffer> {
  const rows = lines
    .map((l, i) => `<text x="40" y="${70 + i * 52}" font-size="30" fill="#1a1a1a">${l}</text>`)
    .join("");
  const png = await rasterizeSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${100 + lines.length * 52}"><rect width="100%" height="100%" fill="#fff"/><g font-family="Helvetica, Arial, sans-serif">${rows}</g></svg>`,
    1000,
    100 + lines.length * 52,
    1
  );
  if (!png) throw new Error("Chromium did not render the page");
  return png;
}

describe.skipIf(!ppocrModelDir() || !chromiumAvailable())(
  "ppocrImage script choice (models)",
  () => {
    const cyrillic = [
      "Отчёт о работе серверов за квартал",
      "Результаты приведены в таблице ниже.",
      "Ежемесячная встреча команды по четвергам",
      "Благодарим вас за доверие и сотрудничество.",
      "Следующее заседание состоится в сентябре."
    ];
    const german = [
      "Die Rechnung wurde am Montag verschickt",
      "und ist innerhalb von vierzehn Tagen zu begleichen.",
      "Bitte überweisen Sie den Betrag auf das Konto.",
      "Wartungsvertrag Server 2.450 EUR netto",
      "Vielen Dank für Ihr Vertrauen."
    ];

    it("reads Cyrillic with the East-Slavic recognizer when no language is given", async () => {
      const read = await ppocrImage(await page(cyrillic));
      expect(read.script).toBe("eslav");
      expect(read.text).toContain("Отчёт");
    }, 120_000);

    it("keeps Latin for Latin text", async () => {
      const read = await ppocrImage(await page(german));
      expect(read.script).toBe("latin");
      expect(read.text).toContain("Rechnung");
    }, 120_000);

    it("trusts a language hint without trying the other recognizers", async () => {
      const read = await ppocrImage(await page(cyrillic), { languages: ["de"] });
      expect(read.script).toBe("latin");
      expect((await ppocrImage(await page(cyrillic), { languages: ["ru"] })).script).toBe("eslav");
    }, 120_000);
  }
);
