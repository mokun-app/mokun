import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { attributeScript } from "./design-pack-contrast-attribute.mjs";

describe.skipIf(!existsSync(chromium.executablePath()))("attributeScript", () => {
  it("finds the winning color and ground declarations, expanding private tokens", async () => {
    const html = `<!doctype html><html><head><style>
      @layer defaults { :root { --fg: #111; --ink: var(--fg); --card: #eee; } }
      body { color: var(--ink); }
      .card { background: var(--card); }
      .card p { color: var(--fg); }
      .card p.note { color: var(--muted); }
    </style></head><body><section class="card"><p class="note">hello</p></section></body></html>`;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent(html);
      const [row] = await page.evaluate(
        attributeScript(["section.card:nth-child(1) > p.note:nth-child(1)"])
      );
      expect(row).toMatchObject({
        fgDecl: "var(--muted)",
        fgSelector: ".card p.note",
        bgDecl: "--card[#eee]",
        bgOwner: "section.card"
      });
    } finally {
      await browser.close();
    }
  });
});
