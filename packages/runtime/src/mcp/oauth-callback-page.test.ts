import { describe, expect, it } from "vitest";
import { APP_PALETTE } from "../utils/app-palette.generated.js";
import { oauthCallbackPage } from "./oauth-callback-page.js";

describe("oauthCallbackPage", () => {
  it("renders a Mokun-themed success page with logo and Palatino", () => {
    const html = oauthCallbackPage("success", "You can close this window and return to Mokun.");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Mokun");
    expect(html).toContain("Connected");
    expect(html).toContain("Palatino");
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toContain('viewBox="0 0 180 180"');
    expect(html).toContain(`--accent:${APP_PALETTE.light.accent}`);
    expect(html).toContain(`--accent:${APP_PALETTE.dark.accent}`);
    expect(html).toContain("prefers-color-scheme:dark");
    expect(html).toContain("You can close this window and return to Mokun.");
  });

  it("escapes attacker-controlled callback text and uses the error heading", () => {
    const html = oauthCallbackPage("error", `<img src=x onerror="alert(1)"> denied`);
    expect(html).toContain("Couldn’t finish signing in");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt; denied");
    expect(html).not.toContain("<img src=x");
  });
});
