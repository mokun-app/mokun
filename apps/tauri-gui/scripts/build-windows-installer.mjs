#!/usr/bin/env node
/**
 * Build the Windows release: the update feed and the offline installer.
 *
 * Expects a staged release sidecar (`prepare-backend-sidecar.mjs --release`).
 * Builds the shell without a Tauri bundle, then `mokun-pack` splits the
 * version folder into components (`installer/components.json`) and appends
 * them to `mokun-setup.exe`. The folder layout is the one the Tauri bundle
 * would install: the exe plus every `bundle.resources` mapping of
 * `src-tauri/tauri.release.conf.json`, so the shell finds its resources the
 * same way in both.
 *
 * Environment:
 *   MOKUN_RELEASE_SIGNING_KEY  base64 PKCS#8 ed25519 key (`mokun-pack keygen`);
 *                              without it the feed is unsigned and in-app
 *                              updates stay off.
 *   MOKUN_RELEASE_PUBLIC_KEY   its public half, compiled into shell and setup.
 *   MOKUN_UPDATE_FEED          feed base URL written into fresh installs.
 *   MOKUN_BUILD_NUMBER         overrides the build number (`scripts/release/build-number.mjs`).
 *   MOKUN_TARGET               Rust target triple (default: the host's); another
 *                              architecture cross-compiles shell and setup.
 *
 * CLI: node apps/tauri-gui/scripts/build-windows-installer.mjs [--skip-shell] [--out <dir>]
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildNumber } from "../../../scripts/release/build-number.mjs";
import { releaseNotesFile } from "../../../scripts/release/release-notes.mjs";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO_ROOT = path.resolve(APP_DIR, "../..");
const SHELL_DIR = path.join(APP_DIR, "src-tauri");
const INSTALLER_DIR = path.join(APP_DIR, "installer");
const EXE = process.platform === "win32" ? ".exe" : "";

const argv = process.argv.slice(2);
const skipShell = argv.includes("--skip-shell");
const outIndex = argv.indexOf("--out");
const OUT_DIR =
  outIndex >= 0 ? path.resolve(argv[outIndex + 1]) : path.join(APP_DIR, "target", "mokun-release");

function run(command, args, options = {}) {
  console.error(`[installer] ${command} ${args.join(" ")}`);
  execFileSync(command, args, { stdio: "inherit", ...options });
}

function git(args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8" }).trim();
}

function hostTarget() {
  const info = execFileSync("rustc", ["-vV"], { cwd: SHELL_DIR, encoding: "utf8" });
  return /^host: (.+)$/m.exec(info)?.[1] ?? "unknown";
}

/**
 * `--notes <file>` for the version's release notes. A test build between a
 * version bump and its notes goes without; the release workflow's plan job is
 * what insists on the file.
 */
export function notesArgs(version, root = REPO_ROOT) {
  const file = releaseNotesFile(version, root);
  return existsSync(file) ? ["--notes", file] : [];
}

/** `--map src=dest` for the exe and every bundled resource folder. */
export function releaseMappings(releaseConfig, shellDir, exePath) {
  const resources = releaseConfig?.bundle?.resources ?? {};
  const maps = [`${exePath}=Mokun.exe`];
  for (const [source, dest] of Object.entries(resources)) {
    const absolute = path.resolve(shellDir, source);
    if (!existsSync(absolute)) throw new Error(`bundle resource ${source} is not staged`);
    maps.push(`${absolute}=${dest}`);
  }
  return maps;
}

function main() {
  const config = JSON.parse(readFileSync(path.join(SHELL_DIR, "tauri.conf.json"), "utf8"));
  const releaseConfig = JSON.parse(
    readFileSync(path.join(SHELL_DIR, "tauri.release.conf.json"), "utf8")
  );
  const version = config.version;
  const build = buildNumber();
  const commit = git(["rev-parse", "--short=12", "HEAD"]);
  const host = hostTarget();
  const target = process.env.MOKUN_TARGET || host;
  // Another architecture than the build host's (x64 on an arm64 machine): the
  // shell and the setup program are cross-compiled; mokun-pack only runs here.
  const cross = target !== host ? ["--target", target] : [];
  const releaseDir = (dir) =>
    cross.length > 0
      ? path.join(dir, "target", target, "release")
      : path.join(dir, "target", "release");

  if (!skipShell) {
    // npm is a .cmd shim on Windows, which needs a shell; the arguments carry no spaces.
    run(
      "npm",
      [
        "run",
        "tauri",
        "--",
        "build",
        "--no-bundle",
        "--config",
        "src-tauri/tauri.release.conf.json",
        ...cross
      ],
      {
        cwd: APP_DIR,
        shell: process.platform === "win32"
      }
    );
  }
  run("cargo", ["build", "--release", "-p", "mokun-pack"], { cwd: INSTALLER_DIR });
  run("cargo", ["build", "--release", "-p", "mokun-setup", ...cross], { cwd: INSTALLER_DIR });

  const exePath = path.join(releaseDir(SHELL_DIR), `mokun-tauri${EXE}`);
  const pack = path.join(INSTALLER_DIR, "target", "release", `mokun-pack${EXE}`);
  const setup = path.join(releaseDir(INSTALLER_DIR), `mokun-setup${EXE}`);
  const feed = path.join(OUT_DIR, "feed");
  mkdirSync(OUT_DIR, { recursive: true });
  rmSync(path.join(feed, "latest.json"), { force: true });

  // The bare setup program ships in the release too, so in-app updates also
  // renew the uninstaller and the post-update relauncher.
  const maps = [
    ...releaseMappings(releaseConfig, SHELL_DIR, exePath),
    `${setup}=Uninstall Mokun.exe`
  ].flatMap((map) => ["--map", map]);
  run(pack, [
    "release",
    ...maps,
    "--components",
    path.join(INSTALLER_DIR, "components.json"),
    "--version",
    version,
    "--build",
    build,
    "--commit",
    commit,
    "--target",
    target,
    ...notesArgs(version),
    "--out",
    feed
  ]);
  const arch = target.startsWith("aarch64")
    ? "arm64"
    : target.startsWith("x86_64")
      ? "x64"
      : target;
  const installer = path.join(OUT_DIR, `Mokun-Setup-${version}-${arch}.exe`);
  run(pack, ["installer", "--setup", setup, "--feed", feed, "--out", installer]);
  console.error(`[installer] ${installer}`);
  console.error(`[installer] feed: ${feed} (upload its contents to the update host)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`[installer] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
