import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import type { Browser, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { installPagePrompts, watchPagePrompts } from "./browser-pane-page-prompts.js";
import { BrowserPanePrompts, type BrowserPanePrompt } from "./browser-pane-prompts.js";

const SITE = "https://login.example.test/";
const PAGE = `<!doctype html><body>
<select id="s" style="position:absolute;left:20px;top:20px;width:120px">
  <option>Germany</option><optgroup label="More"><option>France</option><option disabled>Mars</option></optgroup>
</select>
<input id="f" type="file" multiple accept=".pdf" style="position:absolute;left:20px;top:80px">
<script>document.getElementById("s").addEventListener("change", (e) => { window.changed = e.target.value; });</script>
</body>`;

let browser: Browser | undefined;

beforeAll(async () => {
  const playwright = await loadPlaywrightModule();
  browser = await playwright?.chromium.launch({ headless: true }).catch(() => undefined);
});

afterAll(async () => {
  await browser?.close();
});

async function openPage(userInput = true): Promise<{ page: Page; prompts: BrowserPanePrompts }> {
  const context = await browser!.newContext({ viewport: { width: 600, height: 400 } });
  const prompts = new BrowserPanePrompts(() => undefined);
  await installPagePrompts(context, prompts, { userInputRecent: () => userInput });
  const page = await context.newPage();
  watchPagePrompts(page, prompts);
  await page.route(`${SITE}**`, (route) => route.fulfill({ contentType: "text/html", body: PAGE }));
  await page.goto(SITE);
  return { page, prompts };
}

async function nextPrompt(prompts: BrowserPanePrompts, page: Page): Promise<BrowserPanePrompt> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const prompt = prompts.current(page);
    if (prompt) return prompt;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("no prompt arrived");
}

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")(
  "page prompts in headless Chromium",
  () => {
    it("turns a confirm() into a dialog prompt the user answers", async (context) => {
      if (!browser) return context.skip();
      const { page, prompts } = await openPage();
      await page.evaluate(`setTimeout(() => { window.answer = confirm("Delete the draft?"); })`);
      const prompt = await nextPrompt(prompts, page);
      expect(prompt).toMatchObject({
        kind: "dialog",
        dialog: "confirm",
        message: "Delete the draft?",
        site: "login.example.test"
      });
      expect(prompts.blocking(page)?.id).toBe(prompt.id);
      expect(await prompts.answer(prompt.id, { accept: true })).toEqual({ ok: true });
      expect(await page.evaluate("window.answer")).toBe(true);
      await page.context().close();
    });

    it("shows a dropdown the user opened and applies the pick with a change event", async (context) => {
      if (!browser) return context.skip();
      const { page, prompts } = await openPage();
      await page.mouse.click(40, 28);
      const prompt = await nextPrompt(prompts, page);
      expect(prompt).toMatchObject({
        kind: "select",
        selected: 0,
        options: [
          { label: "Germany", disabled: false },
          { label: "France", disabled: false, group: "More" },
          { label: "Mars", disabled: true, group: "More" }
        ]
      });
      if (prompt.kind !== "select") throw new Error("not a select");
      expect(prompt.anchor.x).toBeCloseTo(20, 0);
      await prompts.answer(prompt.id, { accept: true, index: 1 });
      await expect.poll(() => page.evaluate("window.changed")).toBe("France");
      await page.context().close();
    });

    it("opens no dropdown for a click that is not the user's", async (context) => {
      if (!browser) return context.skip();
      const { page, prompts } = await openPage(false);
      await page.mouse.click(40, 28);
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(prompts.current(page)).toBeNull();
      await page.context().close();
    });

    it("asks about a passkey and lets the site fall back with NotAllowedError", async (context) => {
      if (!browser) return context.skip();
      const { page, prompts } = await openPage();
      await page.evaluate(`void navigator.credentials
        .get({ publicKey: { challenge: new Uint8Array(16) } })
        .then(() => { window.outcome = "resolved"; }, (error) => { window.outcome = error.name; })`);
      const prompt = await nextPrompt(prompts, page);
      expect(prompt).toMatchObject({ kind: "passkey", operation: "sign_in" });
      await prompts.answer(prompt.id, { accept: false });
      await expect.poll(() => page.evaluate("window.outcome")).toBe("NotAllowedError");
      await page.context().close();
    });

    it("withdraws a passkey prompt the page aborted", async (context) => {
      if (!browser) return context.skip();
      const { page, prompts } = await openPage();
      await page.evaluate(`(() => {
        const controller = new AbortController();
        window.abortPasskey = () => controller.abort();
        navigator.credentials.create({
          signal: controller.signal,
          publicKey: {
            challenge: new Uint8Array(16),
            rp: { name: "Example" },
            user: { id: new Uint8Array(8), name: "a", displayName: "A" },
            pubKeyCredParams: [{ type: "public-key", alg: -7 }]
          }
        }).catch(() => undefined);
      })()`);
      expect((await nextPrompt(prompts, page)).kind).toBe("passkey");
      await page.evaluate("window.abortPasskey()");
      await expect.poll(() => prompts.current(page)).toBeNull();
      await page.context().close();
    });

    it("hands the files the user picked to a file chooser", async (context) => {
      if (!browser) return context.skip();
      const { page, prompts } = await openPage();
      const dir = await makeTempDir("mokun-pane-upload-");
      const file = path.join(dir, "report.pdf");
      writeFileSync(file, "%PDF-1.4");
      await page.click("#f");
      const prompt = await nextPrompt(prompts, page);
      expect(prompt).toMatchObject({ kind: "file", multiple: true, accept: ".pdf" });
      await prompts.answer(prompt.id, { accept: true, files: [file] });
      await expect
        .poll(() => page.evaluate('document.getElementById("f").files[0]?.name'))
        .toBe("report.pdf");
      await page.context().close();
    });
  }
);
