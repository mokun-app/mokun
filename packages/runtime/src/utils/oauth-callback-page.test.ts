import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { MOKUN_CALLBACK_CUP_SVG, MOKUN_CALLBACK_WORDMARK_SVG } from "./oauth-callback-logo.js";
import { oauthCallbackPage } from "./oauth-callback-page.js";

const HAND_ART = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../marketing/mokun_website/assets/img/hand"
);

describe("oauthCallbackPage", () => {
  it("renders the success page with the Riso cup, the wordmark and both colour schemes", () => {
    const html = oauthCallbackPage("success", "You can close this window and return to Mokun.");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("<title>Connected · Mokun</title>");
    expect(html).toContain(MOKUN_CALLBACK_CUP_SVG);
    expect(html).toContain(MOKUN_CALLBACK_WORDMARK_SVG);
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain('class="kind-success"');
    expect(html).toContain("You can close this window and return to Mokun.");
    expect(html).not.toContain("data:image/png");
  });

  it("escapes attacker-controlled callback text and uses the error heading", () => {
    const html = oauthCallbackPage("error", `<img src=x onerror="alert(1)"> denied`);
    expect(html).toContain("Couldn’t finish signing in");
    expect(html).toContain('class="kind-error"');
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; denied");
    expect(html).not.toContain("<img src=x");
  });

  it("carries the website's hand-printed art unchanged", () => {
    expect(MOKUN_CALLBACK_CUP_SVG).toBe(
      fs.readFileSync(path.join(HAND_ART, "cup.svg"), "utf8").trim()
    );
    expect(MOKUN_CALLBACK_WORDMARK_SVG).toBe(
      fs.readFileSync(path.join(HAND_ART, "wordmark.svg"), "utf8").trim()
    );
  });
});
