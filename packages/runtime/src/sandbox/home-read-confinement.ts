/**
 * Reads of the user's home are closed by default, not by a list of secrets
 * (which is always one tool behind): every top-level dot-entry of the home and,
 * on macOS, `~/Library/Application Support` are unreadable, and only what a
 * sandboxed toolchain needs is opened again — the version-manager and package
 * caches, git's config, the directories on the shell's `PATH`, and the roots
 * the profile grants (workspace, extra read and write roots). An unknown
 * secret store (a new agent, a CLI's token file) is therefore hidden until
 * someone proves a command needs it. The credential list
 * (`credential-stores.ts`) still wins afterwards for the entries opened here
 * that hold secrets (`~/.cargo/credentials`, `~/.cache/huggingface/token`).
 *
 * Shared by the adapters: Seatbelt turns it into path rules, bubblewrap masks
 * the entries that exist now. Windows needs none — its sandbox account has no
 * right on the user's files outside the granted roots.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { escapeRegExp } from "../utils/literal-string.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { canonicalizeSandboxPath, resolveSandboxSecretDenyPaths } from "./cache-paths.js";
import { credentialStorePaths } from "../workspace/credential-stores.js";
import { escapeSeatbeltPath } from "./network-policy.js";

/**
 * What a toolchain looks for in every folder above a project. It gives up at one it can see but not
 * read: measured for bun, pnpm, prettier, go, cargo, pytest, uv and bundler. Left out on purpose are
 * the files that may hold a token (`.npmrc`, `nuget.config`, `.env`).
 */
export const CLIMBED_PROJECT_ENTRIES = [
  "node_modules",
  "package.json",
  "tsconfig.json",
  "jsconfig.json",
  "pnpm-workspace.yaml",
  "nx.json",
  "turbo.json",
  "lerna.json",
  "biome.json",
  "eslint.config.js",
  "eslint.config.mjs",
  ".prettierrc",
  ".editorconfig",
  "go.mod",
  "go.sum",
  "go.work",
  "go.work.sum",
  "Cargo.toml",
  "Cargo.lock",
  ".cargo/config.toml",
  "rust-toolchain.toml",
  "rustfmt.toml",
  "clippy.toml",
  "pyproject.toml",
  "uv.toml",
  "uv.lock",
  "ruff.toml",
  "pytest.ini",
  "setup.cfg",
  "tox.ini",
  ".python-version",
  ".venv",
  "Gemfile",
  "Gemfile.lock",
  ".ruby-version",
  "pom.xml",
  "settings.gradle",
  "settings.gradle.kts",
  "Directory.Build.props",
  "Directory.Build.targets",
  "Directory.Packages.props",
  "global.json"
] as const;

/**
 * Home-relative places a sandboxed toolchain reads: git's identity and ignore
 * rules, language toolchains and version managers, package and build caches,
 * and what it looks for in every folder above a project.
 * Measured with git, node/npm/pnpm/bun, cargo/rustc, go, uv and python: all
 * start and build with only these (and their `PATH` directories) open.
 */
export const HOME_READABLE_ENTRIES = [
  ".gitconfig",
  ".gitattributes",
  ".gitignore_global",
  ".config/git",
  ".tool-versions",
  ".cargo",
  ".rustup",
  ".nvm",
  ".volta",
  ".bun",
  ".deno",
  ".fnm",
  ".pyenv",
  ".rbenv",
  ".asdf",
  ".sdkman",
  ".homebrew",
  ".swiftpm",
  ".gradle",
  ".m2",
  ".nuget",
  ".dotnet",
  ".yarn",
  ".npm",
  ".pnpm-store",
  ".local",
  ".cache",
  ".android",
  ".gem",
  ".cocoapods",
  ".pub-cache",
  ".ivy2",
  ".sbt",
  ".cabal",
  ".ghcup",
  ".stack",
  ".opam",
  ".mix",
  ".hex",
  ".julia",
  ".conan",
  ".platformio",
  ".rye",
  ".nodenv",
  ".jenv",
  ".goenv",
  ".pixi",
  ".elan",
  ".proto",
  ".tfenv",
  ".krew",
  ".pulumi",
  ".foundry",
  "go",
  "miniconda3",
  "anaconda3",
  "miniforge3",
  "mambaforge",
  ...CLIMBED_PROJECT_ENTRIES
] as const;

/** `~/Library/Application Support` children that toolchains read (macOS). */
export const APP_SUPPORT_READABLE_ENTRIES = [
  "pip",
  "virtualenv",
  "pypoetry",
  "uv",
  "Yarn"
] as const;

/** Include files git follows from the global config: depth, count and size bounds of the plan-time parse. */
const GIT_INCLUDE_MAX_DEPTH = 3; // @provenance design
const GIT_INCLUDE_MAX_FILES = 32; // @provenance cap
const GIT_INCLUDE_MAX_BYTES = 262_144; // @provenance cap

/** A git config with its own top-level name (`~/.gitconfig-work`, `~/.gitconfig.local`) is a sibling of the global one. */
const GIT_CONFIG_SIBLING_PREFIX = ".gitconfig";

function within(inner: string, outer: string): boolean {
  return inner === outer || inner.startsWith(outer.endsWith(path.sep) ? outer : outer + path.sep);
}

function spellings(raw: string): string[] {
  const resolved = path.resolve(raw);
  const canonical = canonicalizeSandboxPath(raw);
  return canonical === resolved ? [canonical] : [canonical, resolved];
}

export interface HomeReadInput {
  homeDir?: string;
  /** `PATH` of the shell: its directories under the home are opened, not their parent: an unlisted `~/.tool/bin` must not open `~/.tool` (its keys); a listed toolchain home is open anyway. */
  pathEnv?: string;
  /** Roots the profile grants (workspace, writable, read-only, read roots): opened wherever they lie. */
  grantedRoots?: readonly string[];
  platform?: NodeJS.Platform;
  /** The Docker opt-in: the CLI reads `~/.docker` (contexts, plugins, buildx). */
  dockerAccess?: boolean;
  /** Open the toolchain entries too (default). A read-confined profile opens only its granted roots. */
  toolchains?: boolean;
}

function readConfigFile(file: string): string | undefined {
  try {
    if (statSync(file).size > GIT_INCLUDE_MAX_BYTES) return undefined;
    return readFileSync(file, "utf8");
  } catch (error) {
    noteSuppressedError("home-read-confinement.git-config", error, "probe");
    return undefined;
  }
}

/** The `path = …` values of `[include]` / `[includeIf "…"]` sections of one git config text. */
function gitIncludePaths(text: string): string[] {
  const found: string[] = [];
  let inInclude = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const section = /^\[\s*([A-Za-z0-9.-]+)/.exec(line);
    if (section) {
      inInclude = /^include(if)?$/i.test(section[1] ?? "");
      continue;
    }
    const value = inInclude ? /^path\s*=\s*(.+)$/i.exec(line)?.[1] : undefined;
    if (value) found.push(value.replace(/\s+[#;].*$/, "").replace(/^"(.*)"$/, "$1"));
  }
  return found;
}

/**
 * Files the global git config includes. git aborts a command whose included
 * file it cannot read, so each target is opened unless it is a credential
 * store. Bounded in depth, count and size; a glob or unreadable file is skipped.
 */
export function gitIncludeTargets(homeDir: string, platform: NodeJS.Platform): string[] {
  const stores = credentialStorePaths(homeDir, platform, undefined, undefined);
  const isStore = (file: string) =>
    stores.files.includes(file) || stores.directories.some((dir) => within(file, dir));
  const found = new Set<string>();
  const visit = (file: string, depth: number): void => {
    const text = readConfigFile(file);
    if (text === undefined) return;
    for (const raw of gitIncludePaths(text)) {
      if (found.size >= GIT_INCLUDE_MAX_FILES || /[*?[]/.test(raw)) continue;
      const expanded = raw.startsWith("~/") ? path.join(homeDir, raw.slice(2)) : raw;
      const target = path.resolve(path.dirname(file), expanded);
      if (found.has(target) || isStore(target)) continue;
      found.add(target);
      if (depth < GIT_INCLUDE_MAX_DEPTH) visit(target, depth + 1);
    }
  };
  visit(path.join(homeDir, ".gitconfig"), 1);
  visit(path.join(homeDir, ".config", "git", "config"), 1);
  return [...found];
}

/** Absolute paths opened inside the closed areas of the home (canonical and plain spellings). */
export function homeReadableRoots(input: HomeReadInput = {}): string[] {
  const homeDir = input.homeDir ?? os.homedir();
  const platform = input.platform ?? process.platform;
  const homes = spellings(homeDir);
  const fromHome = (rels: readonly string[], ...base: string[]) =>
    homes.flatMap((home) => rels.map((rel) => path.join(home, ...base, ...rel.split("/"))));
  const pathDirs = (input.pathEnv ?? process.env.PATH ?? "")
    .split(path.delimiter)
    .filter((entry) => path.isAbsolute(entry))
    .flatMap(spellings)
    .filter((dir) => homes.some((home) => within(dir, home) && dir !== home));
  const toolchains = input.toolchains !== false;
  const roots = [
    ...(toolchains ? fromHome(HOME_READABLE_ENTRIES) : []),
    ...(toolchains && platform === "darwin"
      ? fromHome(APP_SUPPORT_READABLE_ENTRIES, "Library", "Application Support")
      : []),
    ...(toolchains ? pathDirs : []),
    ...(toolchains ? homes.flatMap((home) => gitIncludeTargets(home, platform)) : []),
    ...(input.dockerAccess ? fromHome([".docker"]) : []),
    ...(input.grantedRoots ?? []).flatMap(spellings)
  ];
  return [...new Set(roots)];
}

/**
 * The folders of `roots` a shell may be opened to read, judged by where each
 * really is: a link that leads to the home or above it, to a whole hidden
 * folder of the home, or into a secret directory opens nothing.
 */
export function grantableReadRoots(
  roots: readonly string[],
  homeDir: string = os.homedir()
): string[] {
  const homes = spellings(homeDir);
  const secrets = resolveSandboxSecretDenyPaths({ homeDir }).directories;
  return roots.filter((root) => {
    const real = canonicalizeSandboxPath(root);
    const tooWide = homes.some(
      (home) =>
        within(home, real) || (path.dirname(real) === home && path.basename(real).startsWith("."))
    );
    return !tooWide && !secrets.some((dir) => within(real, dir));
  });
}

/** A path as an ERE literal; a quote cannot be written in a `#"…"` literal, so it matches any character. */
function literalPattern(value: string): string {
  return value
    .split('"')
    .map((part) => escapeRegExp(part))
    .join(".");
}

/**
 * Seatbelt rules: deny file data reads of the closed areas, then allow the
 * opened roots (last match wins). Metadata stays, so `stat` and `realpath`
 * work; contents and directory listings do not.
 */
export function buildHomeReadConfinementRules(input: HomeReadInput = {}): string[] {
  const homeDir = input.homeDir ?? os.homedir();
  const platform = input.platform ?? process.platform;
  const homes = spellings(homeDir);
  const deny = homes.flatMap((home) => [
    `(deny file-read-data (regex #"^${literalPattern(home)}/\\.[^/]*(/.*)?$"))`,
    ...(platform === "darwin"
      ? [
          `(deny file-read-data (subpath ${escapeSeatbeltPath(path.join(home, "Library", "Application Support"))}))`
        ]
      : [])
  ]);
  const gitSiblings =
    input.toolchains === false
      ? []
      : homes.map(
          (home) =>
            `(allow file-read-data (regex #"^${literalPattern(home)}/${escapeRegExp(GIT_CONFIG_SIBLING_PREFIX)}[^/]*$"))`
        );
  const closed = (target: string) =>
    homes.some(
      (home) =>
        target.startsWith(`${home}${path.sep}.`) ||
        within(target, path.join(home, "Library", "Application Support"))
    );
  const allow = homeReadableRoots(input)
    .filter(closed)
    .map((root) => `(allow file-read-data (subpath ${escapeSeatbeltPath(root)}))`);
  return [...deny, ...allow, ...gitSiblings];
}

/**
 * Entries of the closed areas that exist now and are not opened — the mount
 * targets for bubblewrap, which has no path patterns. A closed entry that holds
 * an opened root (`~/.config` holds `~/.config/git`) is walked, not masked.
 */
export function homeReadMaskTargets(
  input: HomeReadInput = {},
  list: (dir: string) => string[] = listDirectory
): string[] {
  const home = canonicalizeSandboxPath(input.homeDir ?? os.homedir());
  const opened = homeReadableRoots({ ...input, homeDir: home });
  const targets: string[] = [];
  const walk = (dir: string, depth: number): void => {
    for (const name of list(dir)) {
      const entry = path.join(dir, name);
      if (opened.some((root) => within(entry, root))) continue;
      if (depth < 3 && opened.some((root) => within(root, entry))) walk(entry, depth + 1);
      else targets.push(entry);
    }
  };
  for (const name of list(home)) {
    if (!name.startsWith(".")) continue;
    if (input.toolchains !== false && name.startsWith(GIT_CONFIG_SIBLING_PREFIX)) continue;
    const entry = path.join(home, name);
    if (opened.some((root) => within(entry, root))) continue;
    if (opened.some((root) => within(root, entry))) walk(entry, 1);
    else targets.push(entry);
  }
  return targets;
}

function listDirectory(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch (error) {
    noteSuppressedError("home-read-confinement.list", error, "probe");
    return [];
  }
}

/** True when `target` is a directory; a mask needs a tmpfs for it and `/dev/null` for a file. */
export function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory();
  } catch (error) {
    noteSuppressedError("home-read-confinement.stat", error, "probe");
    return false;
  }
}
