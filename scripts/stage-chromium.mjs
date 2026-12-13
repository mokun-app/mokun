/**
 * Stage the pinned Playwright Chromium for the Tauri sidecar — the browser the
 * design exports (PDF / PNG / video), the browser pane, browser verify, the
 * portable OCR tier and the research fetcher run on. Without it the runtime
 * downloads ~320 MB from Playwright's CDN on first use, which fails offline,
 * behind a blocked CDN and on links slower than the download window.
 *
 *   <dest>/chromium-<rev>/                Chrome for Testing (executable consumers + headed)
 *   <dest>/chromium_headless_shell-<rev>/ the headless shell `chromium.launch({ headless })` runs
 *
 * That is Playwright's own registry layout (folder names, INSTALLATION_COMPLETE
 * markers), so the runtime only points PLAYWRIGHT_BROWSERS_PATH at `<dest>`
 * (`$MOKUN_RESOURCES/ms-playwright`, `ensure-browsers.ts`). The revision must
 * be the one the shipped `playwright-core/browsers.json` asks for — a pin for
 * another revision is refused (Playwright would not look at it).
 *
 * Pin: `scripts/chromium-pin.json` (archive sha256 + size + executable sha256
 * per target; rewrite it with `node scripts/update-chromium-pin.mjs` after a
 * Playwright upgrade). A digest mismatch always fails; a download failure
 * fails in strict (release) mode and warns otherwise.
 *
 * CLI: node scripts/stage-chromium.mjs [--dest <dir>] [--target <triple>] [--strict]
 */

import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { targetTriple } from "./stage-backend-bundle.mjs";
import { downloadVerified, sha256File, tarExecutable } from "./stage-python-runtime.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CHROMIUM_PIN = path.join("scripts", "chromium-pin.json");

/** Playwright installs both for `install chromium`; headless launches run the shell. */
export const STAGED_BROWSERS = Object.freeze(["chromium", "chromium-headless-shell"]);

const HEX64 = /^[0-9a-f]{64}$/;

/** Playwright's registry folder for a browser revision (`chromium_headless_shell-1243`). */
export function browserFolderName(browser, revision) {
  return `${browser.replace(/-/g, "_")}-${revision}`;
}

/** `{ chromium: { revision, browserVersion }, … }` from a playwright-core package folder. */
export function playwrightChromiumRevisions(playwrightCoreDir) {
  const manifest = JSON.parse(readFileSync(path.join(playwrightCoreDir, "browsers.json"), "utf8"));
  const revisions = {};
  for (const browser of manifest.browsers ?? []) {
    if (STAGED_BROWSERS.includes(browser.name)) {
      revisions[browser.name] = {
        revision: browser.revision,
        browserVersion: browser.browserVersion
      };
    }
  }
  return revisions;
}

/**
 * Why the pin cannot serve this Playwright — empty when it can. Playwright
 * resolves `chromium-<revision>` exactly, so any other revision is dead weight.
 */
export function pinMismatches(pin, revisions) {
  const problems = [];
  for (const browser of STAGED_BROWSERS) {
    const wanted = revisions[browser];
    if (!wanted) {
      problems.push(`playwright-core lists no ${browser}`);
    } else if (wanted.revision !== pin.revision) {
      problems.push(
        `${browser}: Playwright wants revision ${wanted.revision}, the pin has ${pin.revision}`
      );
    } else if (wanted.browserVersion && wanted.browserVersion !== pin.browserVersion) {
      problems.push(
        `${browser}: Playwright wants Chrome ${wanted.browserVersion}, the pin has ${pin.browserVersion}`
      );
    }
  }
  return problems;
}

/** The pinned archives of a target; throws for an unpinned or incomplete target. */
export function resolveChromiumTarget(pin, target) {
  const entry = pin.targets?.[target];
  if (!entry) throw new Error(`${CHROMIUM_PIN} has no assets for target ${target}`);
  for (const browser of STAGED_BROWSERS) {
    const asset = entry.browsers?.[browser];
    if (!asset) throw new Error(`${CHROMIUM_PIN} ${target}: no ${browser}`);
    for (const field of ["path", "executable"]) {
      if (typeof asset[field] !== "string" || asset[field].length === 0) {
        throw new Error(`${CHROMIUM_PIN} ${target} ${browser}: missing ${field}`);
      }
    }
    for (const field of ["sha256", "executableSha256"]) {
      if (!HEX64.test(asset[field] ?? "")) {
        throw new Error(`${CHROMIUM_PIN} ${target} ${browser}: ${field} is not a sha256`);
      }
    }
    if (!Number.isInteger(asset.bytes) || asset.bytes <= 0) {
      throw new Error(`${CHROMIUM_PIN} ${target} ${browser}: missing bytes`);
    }
  }
  return entry;
}

/** Download size of a target's archives (what the installer grows by, before its own compression). */
export function chromiumDownloadBytes(pin, target) {
  const entry = resolveChromiumTarget(pin, target);
  return STAGED_BROWSERS.reduce((sum, browser) => sum + entry.browsers[browser].bytes, 0);
}

function cachedArchiveName(pin, asset) {
  return `${pin.browserVersion}-${path.posix.basename(asset.path)}`;
}

/** Unpack a whole zip into `outDir`, keeping modes and symlinks (the .app and chrome_sandbox need both). */
export function extractZip(archive, outDir) {
  mkdirSync(outDir, { recursive: true });
  if (process.platform === "linux") {
    // GNU tar cannot read zip; bsdtar (libarchive) or unzip can.
    for (const tool of ["bsdtar", "unzip"]) {
      try {
        execFileSync(tool, tool === "unzip" ? ["-v"] : ["--version"], { stdio: "ignore" });
      } catch {
        continue; // not installed — try the next one
      }
      execFileSync(
        tool,
        tool === "unzip" ? ["-q", "-o", archive, "-d", outDir] : ["-xf", archive, "-C", outDir],
        { stdio: "inherit" }
      );
      return;
    }
    throw new Error("staging Chromium on Linux needs bsdtar or unzip");
  }
  // bsdtar (macOS, Windows System32) reads zip.
  execFileSync(tarExecutable(), ["-xf", archive, "-C", outDir], { stdio: "inherit" });
}

function isDigestFailure(message) {
  return /sha256 mismatch|digest mismatch/.test(message);
}

/**
 * Stage Chromium for `target` into `dest` (replaced). `dest` always exists
 * afterwards (empty when nothing was staged) so the Tauri resource mapping
 * resolves on every host.
 * @returns {Promise<{ staged: boolean, revision?: string, browserVersion?: string,
 *   downloadBytes?: number, executables?: Record<string, { path: string, sha256: string }>,
 *   reason?: string }>}
 */
export async function stageChromium({
  root = ROOT,
  dest,
  target = targetTriple(process.platform, process.arch),
  strict = false,
  playwrightCoreDir = path.join(root, "node_modules", "playwright-core"),
  cacheDir = process.env.MOKUN_CHROMIUM_CACHE || path.join(root, ".cache", "chromium"),
  fetchImpl = fetch,
  extractImpl = extractZip,
  log = console.error
}) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  const pin = JSON.parse(await readFile(path.join(root, CHROMIUM_PIN), "utf8"));
  const entry = resolveChromiumTarget(pin, target);
  const scratch = `${dest}.extract`;
  try {
    const mismatch = pinMismatches(pin, playwrightChromiumRevisions(playwrightCoreDir));
    if (mismatch.length > 0) {
      throw new Error(
        `${mismatch.join("; ")} — re-pin with \`node scripts/update-chromium-pin.mjs\``
      );
    }
    mkdirSync(cacheDir, { recursive: true });
    const executables = {};
    for (const browser of STAGED_BROWSERS) {
      const asset = entry.browsers[browser];
      const archive = path.join(cacheDir, cachedArchiveName(pin, asset));
      if (await downloadVerified(`${pin.mirror}/${asset.path}`, asset.sha256, archive, fetchImpl)) {
        log(`[chromium] archive verified: ${asset.path} (${(asset.bytes / 1e6).toFixed(1)} MB)`);
      }
      const folder = browserFolderName(browser, pin.revision);
      const unpacked = path.join(scratch, folder);
      rmSync(unpacked, { recursive: true, force: true });
      extractImpl(archive, unpacked);
      const executable = path.join(unpacked, ...asset.executable.split("/"));
      if (!existsSync(executable)) {
        throw new Error(`${asset.executable} is not in ${path.posix.basename(asset.path)}`);
      }
      const got = await sha256File(executable);
      if (got !== asset.executableSha256) {
        throw new Error(
          `sha256 mismatch for ${asset.executable}: got ${got}, want ${asset.executableSha256}`
        );
      }
      chmodSync(executable, 0o755);
      // Playwright's own "this browser is complete" marker.
      writeFileSync(path.join(unpacked, "INSTALLATION_COMPLETE"), "");
      renameSync(unpacked, path.join(dest, folder));
      executables[browser] = {
        path: path.posix.join(folder, asset.executable),
        sha256: asset.executableSha256
      };
    }
    const downloadBytes = chromiumDownloadBytes(pin, target);
    log(
      `[chromium] staged Chrome for Testing ${pin.browserVersion} (playwright chromium ${pin.revision}) ` +
        `for ${target} (${(downloadBytes / 1e6).toFixed(0)} MB of archives) at ${dest}`
    );
    return {
      staged: true,
      revision: pin.revision,
      browserVersion: pin.browserVersion,
      downloadBytes,
      executables
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    rmSync(dest, { recursive: true, force: true });
    mkdirSync(dest, { recursive: true });
    if (strict || isDigestFailure(reason)) throw new Error(`Chromium staging failed: ${reason}`);
    log(
      `[chromium] WARNING: not staged (${reason}) — the runtime then downloads Chromium on first use`
    );
    return { staged: false, reason };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function argValue(args, flag) {
  const inline = args.find((arg) => arg.startsWith(`${flag}=`));
  if (inline) return inline.slice(flag.length + 1);
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dest = path.resolve(
    argValue(args, "--dest") ?? path.join(ROOT, "apps/tauri-gui/src-tauri/resources/ms-playwright")
  );
  const target = argValue(args, "--target");
  try {
    await stageChromium({ dest, strict: args.includes("--strict"), ...(target ? { target } : {}) });
  } catch (error) {
    console.error(`[chromium] ✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
