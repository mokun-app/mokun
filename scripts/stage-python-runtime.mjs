/**
 * Stage the pinned CPython runtime + data wheels (pandas/numpy/openpyxl/
 * matplotlib) that power `run_analysis`, for one target triple — the one owner
 * for every product that ships the runtime (macOS `bundle-runtime.sh`, Tauri
 * `prepare-backend-sidecar.mjs`). No Homebrew, no runtime downloads.
 *
 * Pins: `python-runtime-pin.json` (one python-build-standalone asset per
 * target) and `python-packages-pin.json` (pure wheels + per-target native
 * wheels). Every download is sha256-hard-checked; wheel digests are also
 * re-checked against the PyPI JSON API so upstream drift fails loudly.
 *
 * The staged interpreter installs its wheels and smoke-imports them, so the
 * build host must be the target (the Tauri release matrix builds on each OS).
 * The runtime resolves the layout in `tools/run-analysis/run-analysis-python.ts`
 * (`python/bin/python3` on macOS/Linux, `python/python.exe` on Windows).
 *
 * CLI: node scripts/stage-python-runtime.mjs [--dest <dir>] [--target <triple>]
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

import { targetTriple } from "./stage-backend-bundle.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function isWindowsTarget(target) {
  return target.endsWith("-windows-msvc");
}

/** Interpreter + stdlib layout of a python-build-standalone install_only tree. */
export function pythonLayout(target, pythonVersion) {
  if (isWindowsTarget(target)) {
    return {
      bin: "python.exe",
      stdlib: "Lib",
      sitePackages: "Lib/site-packages",
      scripts: "Scripts"
    };
  }
  const minor = pythonVersion.split(".").slice(0, 2).join(".");
  const stdlib = `lib/python${minor}`;
  return { bin: "bin/python3", stdlib, sitePackages: `${stdlib}/site-packages`, scripts: "bin" };
}

/** The runtime asset pin for a target; throws when the target is not pinned. */
export function resolveRuntimeAsset(pin, target) {
  const entry = pin.targets?.[target];
  if (!entry?.asset || !entry?.sha256) {
    throw new Error(`python-runtime-pin.json has no asset for target ${target}`);
  }
  return entry;
}

/** The exact wheel closure for a target: `[{ name, version, wheel, sha256 }]`. */
export function resolveWheelSet(packagesPin, target) {
  return Object.entries(packagesPin.packages).map(([name, entry]) => {
    const pinned = entry.wheels ? entry.wheels[target] : entry;
    if (!pinned?.wheel || !pinned?.sha256) {
      throw new Error(`python-packages-pin.json has no ${name} wheel for target ${target}`);
    }
    return { name, version: entry.version, wheel: pinned.wheel, sha256: pinned.sha256 };
  });
}

export async function sha256File(file) {
  return createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
}

/**
 * Download `url` to `dest` unless a file with `sha256` is already there; a
 * digest mismatch throws ("sha256 mismatch …"). Shared with the ffmpeg stager.
 */
export async function downloadVerified(url, sha256, dest, fetchImpl = fetch) {
  if (existsSync(dest) && (await sha256File(dest)) === sha256) return false;
  // Beside the destination, not os.tmpdir(): rename() cannot cross filesystems
  // (tmpfs /tmp, a container bind mount) and fails with EXDEV.
  const tmp = `${dest}.${process.pid}.part`;
  try {
    const res = await fetchImpl(url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} for ${url}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
    const got = await sha256File(tmp);
    if (got !== sha256)
      throw new Error(`sha256 mismatch for ${path.basename(dest)}: got ${got}, want ${sha256}`);
    await rm(dest, { force: true });
    await rename(tmp, dest);
    return true;
  } finally {
    await rm(tmp, { force: true }).catch(() => undefined);
  }
}

/** Download + verify the interpreter archive and wheel closure into `cacheDir`. */
export async function fetchPythonAssets({ runtimePin, packagesPin, target, cacheDir, log }) {
  await mkdir(cacheDir, { recursive: true });
  const runtime = resolveRuntimeAsset(runtimePin, target);
  const runtimeUrl =
    `https://github.com/${runtimePin.repo}/releases/download/` +
    `${encodeURIComponent(runtimePin.tag)}/${encodeURIComponent(runtime.asset)}`;
  const tarball = path.join(cacheDir, runtime.asset);
  if (await downloadVerified(runtimeUrl, runtime.sha256, tarball)) {
    log(`[python] runtime verified: ${runtime.asset}`);
  }

  const wheels = resolveWheelSet(packagesPin, target);
  for (const wheel of wheels) {
    const dest = path.join(cacheDir, wheel.wheel);
    if (existsSync(dest) && (await sha256File(dest)) === wheel.sha256) continue;
    const res = await fetch(`https://pypi.org/pypi/${wheel.name}/${wheel.version}/json`);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${wheel.name} ${wheel.version}`);
    const meta = await res.json();
    const found = (meta.urls ?? []).find((u) => u.filename === wheel.wheel);
    if (!found)
      throw new Error(`wheel ${wheel.wheel} not on PyPI for ${wheel.name} ${wheel.version}`);
    if (found.digests.sha256 !== wheel.sha256) {
      throw new Error(
        `PyPI digest drift for ${wheel.wheel}: PyPI ${found.digests.sha256} != pin ${wheel.sha256}`
      );
    }
    await downloadVerified(found.url, wheel.sha256, dest);
    log(`[python] wheel verified: ${wheel.wheel}`);
  }
  return { tarball, wheels };
}

/** Windows ships bsdtar in System32; a Git-for-Windows GNU tar on PATH misreads `C:` paths. */
export function tarExecutable() {
  if (process.platform !== "win32") return "tar";
  const systemTar = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  return existsSync(systemTar) ? systemTar : "tar";
}

function removeAll(dest, relPaths) {
  for (const rel of relPaths) rmSync(path.join(dest, rel), { recursive: true, force: true });
}

function removeMatching(dir, predicate) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (predicate(name)) rmSync(path.join(dir, name), { recursive: true, force: true });
  }
}

function removeDirsNamed(dir, name, underSitePackagesOnly = false) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const abs = path.join(dir, entry.name);
    if (entry.name === name && (!underSitePackagesOnly || abs.includes("site-packages"))) {
      rmSync(abs, { recursive: true, force: true });
      continue;
    }
    removeDirsNamed(abs, name, underSitePackagesOnly);
  }
}

/**
 * __pycache__, shipped test dirs, pip (install-time only) and interpreter
 * tooling the sandbox never invokes are dead weight. Runs AFTER the smoke
 * import so its bytecode caches cannot leak into the bundle — the shipped app
 * stays byte-sealed, so the runner always executes with PYTHONDONTWRITEBYTECODE.
 * `unittest` stays: pyparsing (a matplotlib dependency) imports it at load.
 */
function stripBuildNoise(dest, layout) {
  removeDirsNamed(dest, "__pycache__");
  removeDirsNamed(path.join(dest, layout.sitePackages), "tests", true);
  removeMatching(
    path.join(dest, layout.sitePackages),
    (name) => name === "pip" || /^pip-.*\.dist-info$/.test(name)
  );
  removeMatching(path.join(dest, layout.scripts), (name) =>
    /^(pip|idle|pydoc|f2py|numpy-config|python3?(\.\d+)?-config)/i.test(name)
  );
  removeAll(
    dest,
    ["ensurepip", "idlelib", "tkinter", "turtledemo", "pydoc.py", "pydoc_data", "lib2to3"].map(
      (name) => path.join(layout.stdlib, name)
    )
  );
  // Windows install_only carries Tcl/Tk for tkinter, which is removed above.
  removeAll(dest, ["tcl"]);
}

/**
 * Stage the interpreter + wheels into `dest` (replaced). Returns the staged
 * interpreter path.
 */
export async function stagePythonRuntime({
  root = ROOT,
  dest,
  target = targetTriple(process.platform, process.arch),
  cacheDir = process.env.MOKUN_PYTHON_CACHE || path.join(root, ".cache", "python-runtime"),
  log = console.error
}) {
  const hostTarget = targetTriple(process.platform, process.arch);
  if (target !== hostTarget) {
    throw new Error(
      `python runtime for ${target} must be staged on a ${target} host (this host is ${hostTarget}): ` +
        "the staged interpreter installs and smoke-imports its wheels"
    );
  }
  const runtimePin = JSON.parse(
    readFileSync(path.join(root, "scripts", "python-runtime-pin.json"), "utf8")
  );
  const packagesPin = JSON.parse(
    readFileSync(path.join(root, "scripts", "python-packages-pin.json"), "utf8")
  );
  const layout = pythonLayout(target, runtimePin.pythonVersion);
  const { tarball, wheels } = await fetchPythonAssets({
    runtimePin,
    packagesPin,
    target,
    cacheDir,
    log
  });

  rmSync(dest, { recursive: true, force: true });
  const extractRoot = `${dest}.extract`;
  rmSync(extractRoot, { recursive: true, force: true });
  await mkdir(extractRoot, { recursive: true });
  execFileSync(tarExecutable(), ["-xzf", tarball, "-C", extractRoot], { stdio: "inherit" });
  // install_only wraps everything in python/ — flatten so the runtime resolves
  // <resources>/python/<bin> directly.
  const archiveRoot = path.join(extractRoot, runtimePin.archiveRoot || "python");
  renameSync(existsSync(archiveRoot) ? archiveRoot : extractRoot, dest);
  rmSync(extractRoot, { recursive: true, force: true });

  const pythonBin = path.join(dest, layout.bin);
  if (!existsSync(pythonBin))
    throw new Error(`staged python has no ${layout.bin} — archive layout changed?`);

  // The requirements file IS the pin; --no-deps --no-index: the pin is the
  // complete, audited closure and nothing is fetched at install time. -I keeps
  // the build machine's user site-packages out: pip took a package found there
  // as installed and left it out of the bundle, and the smoke import found it.
  const requirements = path.join(os.tmpdir(), `mokun-python-requirements-${process.pid}.txt`);
  writeFileSync(requirements, wheels.map((w) => `${w.name}==${w.version}`).join("\n") + "\n");
  try {
    execFileSync(
      pythonBin,
      [
        "-I",
        "-m",
        "pip",
        "install",
        "--no-deps",
        "--no-index",
        "--no-compile",
        "--find-links",
        cacheDir,
        "-r",
        requirements
      ],
      // pip's console-script launchers (Scripts\*.exe on Windows) are zips
      // stamped with the install time, and each wheel's RECORD lists their
      // hashes: without a fixed epoch every staging run ships different bytes
      // and an in-app update re-downloads the unchanged Python component.
      { stdio: "inherit", env: { ...process.env, SOURCE_DATE_EPOCH: "315532800" } }
    );
  } finally {
    rmSync(requirements, { force: true });
  }

  const smoke = execFileSync(
    pythonBin,
    [
      "-I",
      "-c",
      "import pandas, numpy, openpyxl, matplotlib, numbers_parser, PIL, tabulate, bs4, yaml, rapidfuzz; " +
        "print('pandas', pandas.__version__, '| numpy', numpy.__version__, " +
        "'| openpyxl', openpyxl.__version__, '| matplotlib', matplotlib.__version__)"
    ],
    { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", MPLBACKEND: "Agg" } }
  );
  log(`[python] smoke import ok: ${smoke.trim()}`);

  stripBuildNoise(dest, layout);
  log(`[python] staged ${target} runtime at ${dest}`);
  return { pythonBin };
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
    argValue(args, "--dest") ?? path.join(ROOT, "packages/swift-gui/Mokun/Resources/python")
  );
  const target = argValue(args, "--target");
  try {
    await stagePythonRuntime({ dest, ...(target ? { target } : {}) });
  } catch (error) {
    console.error(`[python] ✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
