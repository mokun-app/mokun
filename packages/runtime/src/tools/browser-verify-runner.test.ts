import { describe, expect, it } from "vitest";
import { opClass, recordDuration } from "../utils/learned-deadline.js";
import { overallVerifyBudgetMs, verifyTimeouts } from "./browser-verify/playwright.js";
import { buildVerifyDiagnosis, collapseWarnings } from "./browser-verify/diagnosis.js";
import { validateBrowserVerifyUrl } from "./browser-verify/url-validation.js";

describe("validateBrowserVerifyUrl", () => {
  it("allows loopback hosts for local app testing", () => {
    expect(validateBrowserVerifyUrl("http://127.0.0.1:4321/index.html").ok).toBe(true);
    expect(validateBrowserVerifyUrl("http://localhost:5173/").ok).toBe(true);
  });

  it("allows public https URLs", () => {
    expect(validateBrowserVerifyUrl("https://example.com/page").ok).toBe(true);
  });

  it("blocks cloud metadata and private IPs", () => {
    expect(validateBrowserVerifyUrl("http://169.254.169.254/").ok).toBe(false);
    expect(validateBrowserVerifyUrl("http://192.168.1.10/").ok).toBe(false);
  });
});

describe("overallVerifyBudgetMs", () => {
  it("is always finite and hard-capped so a hung page can never trap the turn", () => {
    const huge = overallVerifyBudgetMs({
      url: "http://localhost/",
      timeoutMs: 60_000,
      clicks: Array.from({ length: 50 }, () => ({ selector: "#x" })),
      screenshotPath: "/tmp/x.png"
    });
    expect(huge).toBe(180_000);
  });

  it("scales with interactions but stays bounded for a simple run", () => {
    const simple = overallVerifyBudgetMs({ url: "http://localhost/" });
    const withClicks = overallVerifyBudgetMs({
      url: "http://localhost/",
      clicks: [{ selector: "#a" }, { selector: "#b" }]
    });
    expect(withClicks).toBeGreaterThan(simple);
    expect(simple).toBeGreaterThanOrEqual(20_000);
    expect(simple).toBeLessThanOrEqual(180_000);
  });
});

describe("verifyTimeouts", () => {
  it("clamps a named timeout and leaves the unnamed default to the learned class", () => {
    const timeouts = (timeoutMs?: number) =>
      verifyTimeouts({ url: "http://localhost/", ...(timeoutMs ? { timeoutMs } : {}) });
    expect(timeouts(500).navigation).toBe(3_000);
    expect(timeouts(600_000).navigation).toBe(60_000);
    expect(timeouts()).toMatchObject({
      navigation: {
        key: opClass("browser-verify", "navigate"),
        priorMs: 15_000,
        ceilingMs: 60_000
      },
      timeoutMs: 15_000,
      waitAfterLoadMs: 500
    });
  });

  it("lets the overall budget follow loads that took longer than the prior", () => {
    const before = overallVerifyBudgetMs({ url: "http://localhost/" });
    for (let i = 0; i < 25; i++)
      recordDuration(opClass("browser-verify", "navigate"), 40_000, "ok");
    expect(overallVerifyBudgetMs({ url: "http://localhost/" })).toBe(before + 2 * 45_000);
    expect(overallVerifyBudgetMs({ url: "http://localhost/", timeoutMs: 15_000 })).toBe(before);
  });
});

describe("collapseWarnings", () => {
  it("groups repeated warnings into N× signatures, most frequent first", () => {
    const out = collapseWarnings([
      "WebGL: program not linked",
      "WebGL: program not linked",
      "WebGL: program not linked",
      "Deprecation notice"
    ]);
    expect(out[0]).toBe("3× WebGL: program not linked");
    expect(out).toContain("Deprecation notice");
  });

  it("normalizes addresses/ids so near-identical warnings collapse", () => {
    const out = collapseWarnings([
      "[.WebGL-0x10400534e00] GL Driver Message",
      "[.WebGL-0x7fac00120000] GL Driver Message"
    ]);
    expect(out).toEqual(["2× [.WebGL-0x…] GL Driver Message"]);
  });
});

describe("buildVerifyDiagnosis", () => {
  it("surfaces an uncaught error as the root cause above the warning noise", () => {
    const d = buildVerifyDiagnosis({
      pageErrors: [
        {
          message: "Cannot read properties of undefined (reading 'columns')",
          location: { url: "http://localhost:5173/src/WorldGenerator.js", lineNumber: 142 }
        }
      ],
      consoleErrors: ["Cannot read properties of undefined (reading 'columns')"],
      consoleWarnings: Array.from({ length: 38 }, () => "WebGL: program not linked")
    });
    expect(d.root_cause?.message).toContain("Cannot read properties");
    expect(d.root_cause?.source).toBe("src/WorldGenerator.js:142");
    expect(d.advice).toContain("src/WorldGenerator.js:142");
    expect(d.collapsed_warnings).toEqual(["38× WebGL: program not linked"]);
  });

  it("prefers a real page error over a bare console error", () => {
    const d = buildVerifyDiagnosis({
      pageErrors: [{ message: "boom" }],
      consoleErrors: ["a resource failed to load", "boom"],
      consoleWarnings: []
    });
    expect(d.root_cause?.message).toBe("boom");
  });

  it("falls back to the first console error when there is no uncaught throw", () => {
    const d = buildVerifyDiagnosis({
      pageErrors: [],
      consoleErrors: ["Failed to fetch /api/data"],
      consoleWarnings: ["minor warning"]
    });
    expect(d.root_cause?.message).toBe("Failed to fetch /api/data");
  });

  it("does not treat pointer-lock environment noise as root cause when a real error exists", () => {
    const d = buildVerifyDiagnosis({
      pageErrors: [
        { message: "The root document of this element is not valid for pointer lock." },
        {
          message: "onHitPlayer is not defined",
          location: { url: "http://127.0.0.1:9/js/enemy.js", lineNumber: 372 }
        }
      ],
      consoleErrors: [
        "The root document of this element is not valid for pointer lock.",
        "onHitPlayer is not defined"
      ],
      consoleWarnings: []
    });
    expect(d.root_cause?.message).toBe("onHitPlayer is not defined");
    expect(d.root_cause?.source).toContain("enemy.js");
    expect(d.collapsed_warnings.some((w) => /pointer lock/i.test(w))).toBe(true);
  });

  it("omits root cause when only environment noise is present", () => {
    const d = buildVerifyDiagnosis({
      pageErrors: [{ message: "The root document of this element is not valid for pointer lock." }],
      consoleErrors: ["The root document of this element is not valid for pointer lock."],
      consoleWarnings: []
    });
    expect(d.root_cause).toBeUndefined();
    expect(d.collapsed_warnings.some((w) => /pointer lock/i.test(w))).toBe(true);
  });
});
