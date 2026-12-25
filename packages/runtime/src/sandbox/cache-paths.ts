import { existsSync, mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";

import { canonicalizeSandboxPath } from "../workspace/sandbox-canonical-path.js";

export { canonicalizeSandboxPath } from "../workspace/sandbox-canonical-path.js";
export * from "./sandbox-temp-paths.js";
export * from "../workspace/sandbox-deny-paths.js";
export * from "../workspace/mokun-state-paths.js";

/**
 * The Windows defaults under `%LOCALAPPDATA%`: download and build caches only.
 * Their siblings stay closed because the user's shell runs what they hold:
 * `pnpm` (global bin), `Yarn\Data` (global installs), `NuGet\plugins-cache`
 * (credential providers), `pypoetry\Cache\virtualenvs`, `Programs` (interpreters),
 * and the R / Python / Julia user libraries.
 */
function windowsCacheCandidates(home: string): string[] {
  const local = path.join(home, "AppData", "Local");
  return [
    path.join(local, "npm-cache"),
    path.join(local, "pnpm", "store"),
    path.join(local, "pnpm-cache"),
    path.join(local, "Yarn", "Cache"),
    path.join(local, "Yarn", "Berry", "cache"),
    path.join(local, "pip", "Cache"),
    path.join(local, "pypa", "virtualenv"),
    path.join(local, "uv", "cache"),
    path.join(local, "go-build"),
    path.join(local, "NuGet", "v3-cache"),
    path.join(local, "node-gyp", "Cache"),
    path.join(local, "pypoetry", "Cache", "cache"),
    path.join(local, "pypoetry", "Cache", "artifacts"),
    path.join(local, "deno")
  ];
}

/**
 * Toolchain cache directories that package managers need for installs inside
 * the workspace. Writable in addition to workspace + temp. Platform-specific
 * paths stay in the flat list: a candidate that does not exist on this OS is
 * a no-op rule (the macOS Library entries already work that way).
 *
 * Caches only: never a directory the user's shell later runs or sources
 * (`~/.cargo/{bin,env}`, `~/.nvm/nvm.sh`, `~/.pyenv/shims`, `~/.bun/bin`,
 * `~/go/bin`, `~/.yarn/bin`) and never a config file a build tool reads on
 * every run (`~/.gradle/init.d`, `~/.m2/settings.xml`, `~/.bundle/config`) —
 * a write there is code execution outside the sandbox on the next command.
 * Installing a runtime or version manager needs `escalate`.
 *
 * Also closed, because each holds something the user's shell or host runs:
 * Corepack's `~/.cache/node/corepack` (package-manager binaries behind shims),
 * uv's `~/.local/share/uv/python` (interpreters), Playwright's
 * `~/Library/Caches/ms-playwright` (the host adopts a browsers folder through
 * `PLAYWRIGHT_BROWSERS_PATH`, `applyBundledPlaywrightBrowsersPath`), Poetry's
 * `virtualenvs` (an interpreter environment `poetry run` starts), CocoaPods'
 * `~/.cocoapods/repos` (podspecs are Ruby that `pod` evaluates), and the
 * RubyGems/Bundler install dirs (gem executables). A denial under one of them
 * names the workspace-local setting (`toolHomeNote`).
 *
 * Some cache roots hold code that runs later all the same: `~/.npm/_npx`
 * (packages `npx` executes), `~/.gradle/wrapper` (the Gradle distribution a
 * project's wrapper starts), `~/.cargo/registry` (crate sources a build
 * compiles and runs), Xcode's DerivedData (an app, a test bundle). That is an
 * accepted trade-off: what such a command writes there is fetched or built for
 * a project whose source the model can already write into the workspace, so
 * the root adds little, while without it installs and builds would need an
 * escalate each time. The host never runs from these roots on its own: stdio
 * MCP servers it launches (`npx -y`, `uvx`, `bunx`, `deno`) get launcher caches
 * under the config dir, which is denied here (`hostLauncherCacheEnv`).
 */
export function resolveToolchainCachePaths(homeDir = os.homedir()): string[] {
  const home = canonicalizeSandboxPath(homeDir);
  const candidates = [
    path.join(home, ".npm"),
    path.join(home, ".cache", "npm"),
    path.join(home, ".pnpm-store"),
    path.join(home, "Library", "Caches", "pnpm"),
    path.join(home, ".yarn", "berry"),
    path.join(home, ".cache", "yarn"),
    path.join(home, "Library", "Caches", "Yarn"),
    path.join(home, ".cargo", "registry"),
    path.join(home, ".cargo", "git"),
    path.join(home, ".rustup", "downloads"),
    path.join(home, ".rustup", "tmp"),
    path.join(home, ".cache", "pip"),
    path.join(home, "Library", "Caches", "pip"),
    path.join(home, ".local", "share", "virtualenv"),
    path.join(home, ".cache", "uv"),
    path.join(home, ".gradle", "caches"),
    path.join(home, ".gradle", "wrapper"),
    path.join(home, ".gradle", "daemon"),
    path.join(home, ".gradle", "native"),
    // Gradle's own working data: the build JVM's temp dir (`.tmp`, it probes
    // symlink support there at startup), worker dirs, notices and Kotlin build
    // reports; init scripts and gradle.properties stay closed.
    path.join(home, ".gradle", ".tmp"),
    path.join(home, ".gradle", "workers"),
    path.join(home, ".gradle", "notifications"),
    path.join(home, ".gradle", "kotlin-profile"),
    // The Kotlin compile daemon's run markers and logs; without it every
    // compile falls back to the slow in-process path and prints errors.
    path.join(home, "Library", "Application Support", "kotlin", "daemon"),
    path.join(home, ".m2", "repository"),
    path.join(home, ".cache", "go-build"),
    path.join(home, "Library", "Caches", "go-build"),
    path.join(home, "go", "pkg"),
    // pnpm's content store only: `~/Library/pnpm` itself holds the global bin.
    path.join(home, "Library", "pnpm", "store"),
    path.join(home, "Library", "Caches", "CocoaPods"),
    // SwiftPM's cache, not `~/Library/org.swift.swiftpm` (configuration, security).
    path.join(home, "Library", "Caches", "org.swift.swiftpm"),
    // The compiler's module cache: SwiftPM compiles `Package.swift` against it,
    // so a cold cache fails every Swift build before a line of the project runs.
    path.join(home, ".cache", "clang", "ModuleCache"),
    path.join(home, "Library", "Caches", "node-gyp"),
    path.join(home, ".cache", "node-gyp"),
    // Poetry's download and wheel caches, not the `virtualenvs` folder beside them.
    path.join(home, "Library", "Caches", "pypoetry", "cache"),
    path.join(home, "Library", "Caches", "pypoetry", "artifacts"),
    path.join(home, ".cache", "pypoetry", "cache"),
    path.join(home, ".cache", "pypoetry", "artifacts"),
    path.join(home, "Library", "Caches", "Homebrew"),
    path.join(home, ".cache", "homebrew"),
    path.join(home, ".nuget", "packages"),
    path.join(home, ".bundle", "cache"),
    // JS runtimes and version managers: their download caches only.
    path.join(home, ".bun", "install", "cache"),
    path.join(home, "Library", "Caches", "deno"),
    path.join(home, ".cache", "deno"),
    path.join(home, ".nvm", ".cache"),
    path.join(home, ".pyenv", "cache"),
    // Native toolchains: the simulator caches, Xcode's build products and the
    // Android SDK's per-user folder (a first build creates `debug.keystore`
    // there; the adb private key inside is a credential and stays denied).
    path.join(home, "Library", "Developer", "CoreSimulator", "Caches"),
    path.join(home, "Library", "Developer", "Xcode", "DerivedData"),
    path.join(home, ".android"),
    ...windowsCacheCandidates(home)
  ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of candidates) {
    const canonical = canonicalizeSandboxPath(candidate);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    out.push(canonical);
  }
  return out;
}

/**
 * The folders a cache base (`~/.cache`, `~/Library/Caches`) still lacks above
 * a toolchain cache root. The Seatbelt profile lets a tool create its root but
 * not the folders above it, so on a cold cache (`~/.cache/clang` missing) the
 * first compile fails. Only folders inside a cache base: elsewhere a created
 * parent (`~/.cargo`, `~/.gradle`) is a folder the user's tools read as an
 * install, and a sandbox rule that allowed the create would allow a rename
 * onto that path as well.
 */
export function missingCacheRootParents(homeDir = os.homedir()): string[] {
  const home = canonicalizeSandboxPath(homeDir);
  const bases = [path.join(home, ".cache"), path.join(home, "Library", "Caches")];
  const inBase = (dir: string): boolean =>
    bases.some((base) => dir === base || dir.startsWith(`${base}${path.sep}`));
  const missing = new Set<string>();
  for (const root of resolveToolchainCachePaths(home)) {
    const chain: string[] = [];
    let dir = path.dirname(root);
    while (dir !== home && dir !== path.dirname(dir) && !existsSync(dir)) {
      chain.push(dir);
      dir = path.dirname(dir);
    }
    if (chain.every(inBase)) for (const parent of chain) missing.add(parent);
  }
  return [...missing].sort();
}

/** Create the missing cache-base parents of the cache roots before a sandboxed spawn. */
export function ensureCacheRootParents(homeDir = os.homedir()): void {
  for (const dir of missingCacheRootParents(homeDir)) {
    try {
      mkdirSync(dir, { recursive: true });
    } catch (error) {
      noteSuppressedError("cache-paths.ensureCacheRootParents", error, "best-effort");
    }
  }
}
