import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import {
  browserFolderName,
  chromiumDownloadBytes,
  pinMismatches,
  playwrightChromiumRevisions,
  resolveChromiumTarget,
  STAGED_BROWSERS,
  stageChromium
} from "./stage-chromium.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const PIN = JSON.parse(readFileSync(path.join(ROOT, "scripts", "chromium-pin.json"), "utf8"));
const SHIPPING = [
  "x86_64-unknown-linux-gnu",
  "aarch64-unknown-linux-gnu",
  "x86_64-pc-windows-msvc",
  "aarch64-pc-windows-msvc",
  "aarch64-apple-darwin"
];
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const quiet = () => undefined;

describe("chromium pin", () => {
  it("names the revision the installed Playwright launches", () => {
    // Fails after a Playwright upgrade until `node scripts/update-chromium-pin.mjs` re-pins.
    const core = path.join(ROOT, "node_modules", "playwright-core");
    expect(pinMismatches(PIN, playwrightChromiumRevisions(core))).toEqual([]);
    expect(JSON.parse(readFileSync(path.join(core, "package.json"), "utf8")).version).toBe(
      PIN.playwright
    );
  });

  it("matches the Playwright the bundles install", () => {
    const lock = JSON.parse(
      readFileSync(path.join(ROOT, "scripts", "bundle-package-lock.json"), "utf8")
    );
    expect(lock.packages["node_modules/playwright-core"].version).toBe(PIN.playwright);
  });

  it.each(SHIPPING)("pins both archives with digests and sizes for %s", (target) => {
    const entry = resolveChromiumTarget(PIN, target);
    for (const browser of STAGED_BROWSERS) {
      expect(entry.browsers[browser].path).toContain(`/${PIN.browserVersion}/${entry.platform}/`);
    }
    // ~300 MB per target today; a pin far off that is a wrong asset, not a new Chrome.
    expect(chromiumDownloadBytes(PIN, target)).toBeGreaterThan(150e6);
    expect(chromiumDownloadBytes(PIN, target)).toBeLessThan(600e6);
  });

  it("fails loudly for an unpinned or malformed target", () => {
    expect(() => resolveChromiumTarget(PIN, "riscv64-unknown-linux-gnu")).toThrow(/no assets/);
    const linux = PIN.targets["x86_64-unknown-linux-gnu"];
    const broken = {
      targets: {
        t: {
          ...linux,
          browsers: {
            ...linux.browsers,
            "chromium-headless-shell": {
              ...linux.browsers["chromium-headless-shell"],
              executableSha256: "nope"
            }
          }
        }
      }
    };
    expect(() => resolveChromiumTarget(broken, "t")).toThrow(/executableSha256/);
  });
});

describe("pinMismatches", () => {
  const pin = { revision: "1243", browserVersion: "153.0.8010.12" };
  const both = (revision, browserVersion) => ({
    chromium: { revision, browserVersion },
    "chromium-headless-shell": { revision, browserVersion }
  });

  it("accepts the revision Playwright launches", () => {
    expect(pinMismatches(pin, both("1243", "153.0.8010.12"))).toEqual([]);
  });

  it("refuses another revision — Playwright never looks at it", () => {
    expect(pinMismatches(pin, both("1250", "154.0.1.0"))).toHaveLength(2);
    expect(pinMismatches(pin, { chromium: { revision: "1243" } })).toEqual([
      "playwright-core lists no chromium-headless-shell"
    ]);
  });

  it("names Playwright's registry folders", () => {
    expect(browserFolderName("chromium", "1243")).toBe("chromium-1243");
    expect(browserFolderName("chromium-headless-shell", "1243")).toBe(
      "chromium_headless_shell-1243"
    );
  });
});

/**
 * A temp repo root with a one-target pin over local "archives" in the stager
 * cache and a playwright-core browsers.json. `extractImpl` stands in for the
 * zip tool: each archive's bytes name the executable it unpacks.
 */
function fixture({ revision = "1243", executableDigest } = {}) {
  const root = makeTempDirSync("mokun-chromium-stage-");
  const target = "x86_64-unknown-linux-gnu";
  const cacheDir = path.join(root, "cache");
  mkdirSync(cacheDir);
  const browsers = {};
  for (const [browser, executable] of [
    ["chromium", "chrome-linux64/chrome"],
    ["chromium-headless-shell", "chrome-headless-shell-linux64/chrome-headless-shell"]
  ]) {
    const zip = `${browser}.zip`;
    writeFileSync(path.join(cacheDir, `153.0.8010.12-${zip}`), executable);
    browsers[browser] = {
      path: `builds/cft/153.0.8010.12/linux64/${zip}`,
      sha256: sha256(executable),
      bytes: executable.length,
      executable,
      executableSha256: executableDigest ?? sha256(`binary:${executable}`)
    };
  }
  const pin = {
    mirror: "https://cdn.example.invalid",
    playwright: "1.63.0",
    revision: "1243",
    browserVersion: "153.0.8010.12",
    targets: { [target]: { platform: "linux64", browsers } }
  };
  mkdirSync(path.join(root, "scripts"));
  writeFileSync(path.join(root, "scripts", "chromium-pin.json"), JSON.stringify(pin));
  const playwrightCoreDir = path.join(root, "playwright-core");
  mkdirSync(playwrightCoreDir);
  writeFileSync(
    path.join(playwrightCoreDir, "browsers.json"),
    JSON.stringify({
      browsers: STAGED_BROWSERS.map((name) => ({
        name,
        revision,
        browserVersion: "153.0.8010.12"
      }))
    })
  );
  const extractImpl = (archive, outDir) => {
    const executable = readFileSync(archive, "utf8");
    const file = path.join(outDir, ...executable.split("/"));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `binary:${executable}`);
  };
  return {
    root,
    target,
    cacheDir,
    playwrightCoreDir,
    extractImpl,
    dest: path.join(root, "out", "ms-playwright")
  };
}

const noNetwork = () => {
  throw new Error("no network in tests");
};

describe("stageChromium", () => {
  it("unpacks both browsers in Playwright's registry layout with completion markers", async () => {
    const { dest, ...options } = fixture();
    const result = await stageChromium({ ...options, dest, fetchImpl: noNetwork, log: quiet });
    expect(result).toMatchObject({ staged: true, revision: "1243" });
    expect(readdirSync(dest).sort()).toEqual(["chromium-1243", "chromium_headless_shell-1243"]);
    for (const folder of readdirSync(dest)) {
      expect(existsSync(path.join(dest, folder, "INSTALLATION_COMPLETE"))).toBe(true);
    }
    const shell = result.executables["chromium-headless-shell"];
    expect(shell.path).toBe(
      "chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell"
    );
    expect(statSync(path.join(dest, ...shell.path.split("/"))).mode & 0o111).not.toBe(0);
  });

  it("refuses a pin for another Playwright revision, even outside release", async () => {
    const { dest, ...options } = fixture({ revision: "1250" });
    const warnings = [];
    const dev = await stageChromium({
      ...options,
      dest,
      fetchImpl: noNetwork,
      log: (line) => warnings.push(line)
    });
    expect(dev).toMatchObject({ staged: false });
    expect(warnings.join("\n")).toMatch(/update-chromium-pin\.mjs/);
    await expect(
      stageChromium({ ...options, dest, strict: true, fetchImpl: noNetwork, log: quiet })
    ).rejects.toThrow(/wants revision 1250/);
    expect(readdirSync(dest)).toEqual([]);
  });

  it("always fails on an executable digest mismatch, strict or not", async () => {
    const { dest, ...options } = fixture({ executableDigest: "0".repeat(64) });
    await expect(
      stageChromium({ ...options, dest, strict: false, fetchImpl: noNetwork, log: quiet })
    ).rejects.toThrow(/sha256 mismatch/);
    expect(readdirSync(dest)).toEqual([]);
  });

  it("always fails on an archive digest mismatch", async () => {
    const { dest, root, ...options } = fixture();
    await expect(
      stageChromium({
        ...options,
        root,
        dest,
        cacheDir: path.join(root, "empty-cache"),
        fetchImpl: async () => new Response("tampered"),
        log: quiet
      })
    ).rejects.toThrow(/sha256 mismatch/);
  });

  it("warns on a download failure in dev and fails in strict mode", async () => {
    const { dest, root, ...options } = fixture();
    const offline = async () => {
      throw new Error("getaddrinfo ENOTFOUND cdn.playwright.dev");
    };
    const cacheDir = path.join(root, "empty-cache");
    const warnings = [];
    const dev = await stageChromium({
      ...options,
      root,
      dest,
      cacheDir,
      fetchImpl: offline,
      log: (line) => warnings.push(line)
    });
    expect(dev).toMatchObject({ staged: false });
    expect(warnings.join("\n")).toMatch(/downloads Chromium on first use/);
    expect(existsSync(dest)).toBe(true);
    await expect(
      stageChromium({
        ...options,
        root,
        dest,
        cacheDir,
        strict: true,
        fetchImpl: offline,
        log: quiet
      })
    ).rejects.toThrow(/ENOTFOUND/);
  });
});
