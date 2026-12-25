/**
 * The names third-party source goes by, per ecosystem: the data of
 * `third-party-source.ts`, which decides what each one proves. Sources: GitHub
 * Linguist (`vendor.yml`, `generated.rb`) and the github/gitignore templates.
 *
 * Linguist's names for files a team does write (`controls.js`, `cache/`,
 * `env/`, `testdata/`, `.github/`, `Jenkinsfile`) are left out: it sorts
 * repository statistics, here a wrong hit would hide the user's own code from
 * a check.
 */

/**
 * Folders only a package manager fills, whatever the project's language: the
 * name alone is proof at any depth.
 */
export const PACKAGE_MANAGER_DIRS: ReadonlySet<string> = new Set([
  // JavaScript: npm, Bower, jspm, Snowpack, Yarn, pnpm, Flow
  "node_modules",
  "bower_components",
  "jspm_packages",
  "web_modules",
  ".yarn",
  ".pnpm-store",
  "flow-typed",
  // Python
  "site-packages",
  "dist-packages",
  "__pypackages__",
  ".venv",
  ".eggs",
  ".tox",
  ".nox",
  // Ruby, Go, PHP / Haxe / VBA, Lua, Nim, Elm, PureScript, D
  ".bundle",
  "Godeps",
  ".haxelib",
  "xvba_modules",
  "lua_modules",
  ".luarocks",
  "nimbledeps",
  "elm-stuff",
  ".spago",
  ".psci_modules",
  ".dub",
  // Apple
  "Pods",
  "Carthage",
  "SourcePackages",
  // JVM, .NET
  ".gradle",
  ".m2",
  ".ivy2",
  ".cpcache",
  "paket-files",
  // Dart, OCaml, Haskell, R, Crystal
  ".dart_tool",
  ".pub-cache",
  "_opam",
  "_esy",
  ".stack-work",
  ".cabal-sandbox",
  "packrat",
  ".shards",
  // C and C++: CMake FetchContent, vcpkg, Conan; Zig; Terraform
  "_deps",
  "vcpkg_installed",
  ".conan",
  ".conan2",
  "zig-pkg",
  ".terraform"
]);

/** Folders only a build tool writes: compiled or generated output, never edited. */
export const BUILD_OUTPUT_DIRS: ReadonlySet<string> = new Set([
  "__pycache__",
  "__generated__",
  "generated",
  "Generated",
  "DerivedData",
  ".build",
  ".next",
  ".nuxt",
  ".svelte-kit",
  ".astro",
  ".angular",
  ".turbo",
  ".parcel-cache",
  ".serverless",
  ".kotlin",
  "dist-newstyle",
  "CMakeFiles",
  "nimcache",
  "zig-out",
  ".zig-cache",
  "zig-cache",
  "htmlcov",
  "cdk.out"
]);

/**
 * Folders with an everyday name that a tool fills only beside its own project
 * file: `target/` belongs to Cargo next to a `Cargo.toml`, and to the user
 * anywhere else. `*.ext` matches any file with that extension.
 */
export const DIRS_BESIDE_PROJECT_FILE: Readonly<Record<string, readonly string[]>> = {
  target: ["Cargo.toml", "pom.xml", "build.sbt", "project.clj"],
  build: ["build.gradle", "build.gradle.kts", "gleam.toml", "pubspec.yaml", "CMakeLists.txt"],
  deps: ["mix.exs", "rebar.config", "erlang.mk"],
  _build: ["mix.exs", "rebar.config", "dune-project", "conf.py"],
  _checkouts: ["rebar.config"],
  bin: ["*.csproj", "*.fsproj", "*.vbproj"],
  obj: ["*.csproj", "*.fsproj", "*.vbproj"],
  lib: ["foundry.toml", "shard.yml"],
  output: ["spago.yaml", "spago.dhall"],
  subprojects: ["meson.build"],
  library: ["renv.lock", "activate.R"]
};

/** A folder holding one of these is an installed tree, whatever it is called (a venv named `env`, a cargo-vendored crate). */
export const INSTALLED_TREE_MARKERS = ["pyvenv.cfg", "conda-meta", ".cargo-checksum.json"] as const;

/** Names teams give the folder for copied-in code. */
export const VENDOR_DIR = /^(?:vendor(?:s|ed)?|third[-_]?party|3rd[-_]?party)$/i;
/**
 * Looser names for the same, which also carry other meanings: they count only
 * with evidence inside. `libs/` and `plugins/` stay out: monorepos keep their
 * own packages there, each with a manifest.
 */
export const LOOSE_VENDOR_DIR = /^(?:externs?|externals?|dependencies|deps)$/i;
/** NuGet's restore folder: `packages/Name.1.2.3/`. */
export const NUGET_PACKAGE = /(?:^|\/)packages\/[^/]+\.\d+(?:\.\d+)+\//i;

/** Names a published package carries at its root. */
export const PACKAGE_ROOT_FILE =
  /^(?:(?:un)?licen[cs]e|copying|notice|copyright)(?:[.-].*)?$|^(?:package\.json|bower\.json|composer\.json|modules\.txt|cargo\.toml|.+\.(?:gemspec|podspec|nuspec|cabal|opam|rockspec))$/i;

/** File names a generator or bundler gives its output; the header or body of any other one says it. */
export const GENERATED_FILE_NAME =
  /\.(?:g|gen|generated|freezed|pb|designer)\.[^./]+$|[._-]generated\.[^./]+$|_pb2(?:_grpc)?\.pyi?$|\.pb\.(?:go|cc|h|swift)$|\.feature\.cs$|^(?:moc|qrc)_[^/]+\.cpp$|_tlb\.pas$|\.zep\.(?:c|h|php)$|^\.pnp\./i;
export const MINIFIED_FILE_NAME = /[.-]min\.(?:[cm]?js|css)$/i;

/** `jquery-3.7.1.js`, `three.module.js`, `vue.global.prod.js`: the version or build flavor a publisher puts in the name. */
export const PUBLISHED_FILE_NAME =
  /[.-]v?\d+\.\d+(?:\.\d+)?(?:[.-][^/]*)?\.[cm]?js$|\.(?:module|esm(?:-[a-z]+)?|umd|iife|global|amd|cjs|pkgd|bundle|slim|prod|production|development|runtime)(?:\.[a-z-]+)?\.js$/i;
