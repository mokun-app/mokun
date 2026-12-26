import { describe, expect, it } from "vitest";
import {
  BROWSER_VERIFY_INFRA_MESSAGE,
  isBrowserVerificationInfrastructureFailure,
  looksLikeBrowserInfrastructureError
} from "./browser-verify-infrastructure-failure.js";

describe("browser-verify infrastructure failure", () => {
  it("classifies missing executable / package as infrastructure", () => {
    expect(
      isBrowserVerificationInfrastructureFailure(
        JSON.stringify({
          success: false,
          playwright_available: false,
          failure_class: "infrastructure",
          error: "Playwright is not installed."
        })
      )
    ).toBe(true);
    expect(
      isBrowserVerificationInfrastructureFailure(
        JSON.stringify({
          success: false,
          playwright_available: true,
          error: "browserType.launch: Executable doesn't exist at /tmp/chrome"
        })
      )
    ).toBe(true);
    expect(looksLikeBrowserInfrastructureError("Failed to launch browser")).toBe(true);
  });

  it("does not treat product assertion failures as infrastructure", () => {
    expect(
      isBrowserVerificationInfrastructureFailure(
        JSON.stringify({
          success: false,
          playwright_available: true,
          error: "One or more keyboard actions failed."
        })
      )
    ).toBe(false);
    expect(
      isBrowserVerificationInfrastructureFailure(
        JSON.stringify({
          success: false,
          playwright_available: true,
          error: "Console errors detected.",
          summary: "ROOT CAUSE: AssetSprites is not defined"
        })
      )
    ).toBe(false);
  });

  it("degrade message never tells the model to npm-install playwright into the project", () => {
    expect(BROWSER_VERIFY_INFRA_MESSAGE).toMatch(/UNAVAILABLE/i);
    expect(BROWSER_VERIFY_INFRA_MESSAGE).not.toMatch(/npm install -D playwright/);
  });
});
