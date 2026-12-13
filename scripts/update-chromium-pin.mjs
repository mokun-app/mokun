/**
 * Rewrite `scripts/chromium-pin.json` for the Playwright version the runtime
 * ships: reads `playwright-core/browsers.json` (revision + Chrome for Testing
 * version), downloads the Chrome for Testing and headless-shell zips of every
 * target from Playwright's CDN, and records each archive's sha256 and size plus
 * the digest of the executable inside. The CDN publishes no digests, so this
 * pins what it served at pin time — review the diff like any dependency bump.
 * Run it after every Playwright upgrade (`stage-chromium.test.mjs` fails until
 * the pin names the revision the installed Playwright asks for).
 *
 * CLI: node scripts/update-chromium-pin.mjs
 */

import {
  createWriteStream,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { rename } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

import { extractMember } from "./stage-ffmpeg.mjs";
import { sha256File } from "./stage-python-runtime.mjs";
import { CHROMIUM_PIN, playwrightChromiumRevisions } from "./stage-chromium.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pinPath = path.join(root, CHROMIUM_PIN);
const previous = JSON.parse(readFileSync(pinPath, "utf8"));
const coreDir = path.join(root, "node_modules", "playwright-core");
const playwrightVersion = JSON.parse(
  readFileSync(path.join(coreDir, "package.json"), "utf8")
).version;
const revisions = playwrightChromiumRevisions(coreDir);
const { revision, browserVersion } = revisions.chromium;
if (revisions["chromium-headless-shell"].revision !== revision) {
  throw new Error("chromium and chromium-headless-shell carry different revisions");
}

/** Chrome for Testing platform per target — Windows on Arm runs the x64 build, as Playwright does. */
const CFT_PLATFORM = {
  "x86_64-unknown-linux-gnu": "linux64",
  "aarch64-unknown-linux-gnu": "linux-arm64",
  "x86_64-pc-windows-msvc": "win64",
  "aarch64-pc-windows-msvc": "win64",
  "aarch64-apple-darwin": "mac-arm64"
};

function executableOf(browser, platform) {
  if (browser === "chromium") {
    if (platform.startsWith("mac")) {
      return `chrome-${platform}/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
    }
    return `chrome-${platform}/chrome${platform === "win64" ? ".exe" : ""}`;
  }
  const exe = `chrome-headless-shell${platform === "win64" ? ".exe" : ""}`;
  return `chrome-headless-shell-${platform}/${exe}`;
}

const cacheDir = path.join(root, ".cache", "chromium");
mkdirSync(cacheDir, { recursive: true });

async function download(url, dest) {
  const tmp = `${dest}.${process.pid}.part`;
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
  await rename(tmp, dest);
}

const assets = new Map();
async function describe(browser, platform) {
  const zip =
    browser === "chromium" ? `chrome-${platform}.zip` : `chrome-headless-shell-${platform}.zip`;
  const assetPath = `builds/cft/${browserVersion}/${platform}/${zip}`;
  if (assets.has(assetPath)) return assets.get(assetPath);
  const archive = path.join(cacheDir, `${browserVersion}-${zip}`);
  await download(`${previous.mirror}/${assetPath}`, archive);
  const executable = executableOf(browser, platform);
  const scratch = path.join(cacheDir, `.update-${process.pid}`);
  try {
    const entry = {
      path: assetPath,
      sha256: await sha256File(archive),
      bytes: statSync(archive).size,
      executable,
      executableSha256: await sha256File(extractMember(archive, executable, scratch))
    };
    assets.set(assetPath, entry);
    console.log(`[chromium-pin] ${assetPath}: ${(entry.bytes / 1e6).toFixed(1)} MB`);
    return entry;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const targets = {};
for (const [target, platform] of Object.entries(CFT_PLATFORM)) {
  targets[target] = {
    platform,
    browsers: {
      chromium: await describe("chromium", platform),
      "chromium-headless-shell": await describe("chromium-headless-shell", platform)
    }
  };
}

const pin = { ...previous, playwright: playwrightVersion, revision, browserVersion, targets };
writeFileSync(pinPath, `${JSON.stringify(pin, null, 2)}\n`);
console.log(
  `[chromium-pin] wrote ${CHROMIUM_PIN} (playwright ${playwrightVersion}, chromium ${revision} = ${browserVersion})`
);
// The archives stay in .cache/chromium: the stager reuses them while the digests match.
