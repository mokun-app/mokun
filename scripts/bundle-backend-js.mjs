/**
 * One owner for how the shipped backend JS is loaded: bundle the entry points
 * of a staged runtime in place.
 *
 * Unbundled, a runtime start resolves, reads and links ~3,500 module files
 * (most of the time before `main()`). The bundle replaces each entry point
 * (the CLI's `bin.js`, the runtime package's exports and every worker entry)
 * with an esbuild bundle at the same path; shared code goes to split chunks,
 * so a dynamic `import()` stays lazy. Third-party packages stay external.
 *
 * Every other file of the dist tree stays where it was: assets, scripts that a
 * child process runs by path and the targets of `import.meta.url` lookups keep
 * resolving. `import.meta.url` / `dirname` / `filename` of each input module
 * become its original path, computed at run time relative to the output file
 * the code landed in: the bundle is built in the repo and then copied into the
 * app, so a path fixed at build time would point back into the repo.
 *
 * Callers: `bundle-runtime.sh` (CLI: `node scripts/bundle-backend-js.mjs <runtime dir>`)
 * and `stage-backend-bundle.mjs` (import).
 */

import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild";

/** `new URL("./x.js", import.meta.url)` — how runtime code names a worker entry. */
const WORKER_URL = /new URL\(\s*["'](\.{1,2}\/[^"']+\.js)["']\s*,\s*import\.meta\.url\s*\)/g;

function listJs(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJs(abs));
    else if (entry.name.endsWith(".js")) out.push(abs);
  }
  return out;
}

/** Worker entry files referenced from `dist` by `new URL(..., import.meta.url)`. */
export function findWorkerEntries(dist) {
  const entries = new Set();
  for (const file of listJs(dist)) {
    const text = readFileSync(file, "utf8");
    for (const match of text.matchAll(WORKER_URL)) {
      const target = path.resolve(path.dirname(file), match[1]);
      if (existsSync(target)) entries.add(target);
    }
  }
  return [...entries].sort();
}

/** Where the outbase is, seen from an output file; filled in per file after the build. */
const ROOT_PLACEHOLDER = "__MOKUN_OUTBASE_FROM_THIS_FILE__";

/**
 * Top of every output file: `require` for bundled CommonJS-style calls, and the
 * helper the pinned `import.meta` values resolve through.
 */
const BANNER = [
  "import { createRequire as __mokunCreateRequire } from 'node:module';",
  "import { fileURLToPath as __mokunFileURLToPath } from 'node:url';",
  "const require = __mokunCreateRequire(import.meta.url);",
  `const __mokunOutbase = new URL(${JSON.stringify(ROOT_PLACEHOLDER)}, import.meta.url);`,
  "const __mokunModuleUrl = (relative) => new URL(relative, __mokunOutbase).href;"
].join(" ");

/**
 * Gives each loaded module its own `import.meta.url` / `dirname` / `filename`
 * (in expression position only): its path relative to `outbase`, resolved
 * against the output file's location when the code runs.
 */
function pinImportMeta(outbase) {
  // esbuild hands over real paths (`/private/var/…` on macOS), so the base must be one too.
  const base = realpathSync(outbase);
  return {
    name: "pin-import-meta",
    setup(build) {
      build.onLoad({ filter: /\.js$/ }, async (args) => {
        const source = readFileSync(args.path, "utf8");
        if (!source.includes("import.meta")) return undefined;
        const relative = path.relative(base, realpathSync(args.path)).split(path.sep).join("/");
        const { code } = await esbuild.transform(source, {
          loader: "js",
          format: "esm",
          sourcefile: args.path,
          sourcemap: "inline",
          define: {
            "import.meta.url": "__mokunImportMetaUrl",
            "import.meta.dirname": "__mokunImportMetaDirname",
            "import.meta.filename": "__mokunImportMetaFilename"
          }
        });
        const pinned =
          `const __mokunImportMetaUrl = __mokunModuleUrl(${JSON.stringify(relative)});` +
          " const __mokunImportMetaFilename = __mokunFileURLToPath(__mokunImportMetaUrl);" +
          ' const __mokunImportMetaDirname = __mokunFileURLToPath(new URL(".", __mokunImportMetaUrl)).replace(/[\\\\/]$/, "");\n';
        // An entry's `#!` line is only valid as the very first one.
        const start = code.match(/^#!.*\n/)?.[0] ?? "";
        return { contents: start + pinned + code.slice(start.length), loader: "js" };
      });
    }
  };
}

function bundleOptions(entryPoints, outbase) {
  return {
    entryPoints,
    // Paths in the output (module comments, metafile keys) are relative to here, never the build machine's.
    absWorkingDir: realpathSync(outbase),
    outbase,
    outdir: outbase,
    allowOverwrite: true,
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "node",
    target: "node22",
    packages: "external",
    chunkNames: "_chunks/[name]-[hash]",
    // Strips comments and escapes non-ASCII: V8 keeps every module source as a
    // string, two bytes per character once one character is outside Latin-1.
    legalComments: "none",
    charset: "ascii",
    // No `keepNames`: it wraps inner functions in a module helper, and a function
    // Playwright sends into a page (`evaluate(fn)`) must run without its module.
    sourcemap: "linked",
    sourcesContent: false,
    banner: { js: BANNER },
    plugins: [pinImportMeta(outbase)],
    metafile: true,
    logLevel: "warning"
  };
}

/** Fills each output file's banner with the way from that file back to `outbase`. */
function anchorOutputs(outputs, outbase) {
  const base = realpathSync(outbase);
  for (const output of outputs) {
    if (!output.endsWith(".js")) continue;
    const file = realpathSync(path.resolve(base, output));
    const back = path.relative(path.dirname(file), base).split(path.sep).join("/");
    const text = readFileSync(file, "utf8");
    writeFileSync(file, text.replace(ROOT_PLACEHOLDER, back ? `${back}/` : "./"));
  }
}

/**
 * Bundle the staged runtime under `runtimeDir` in place: `host-dist` and
 * `node_modules/@mokun/runtime/dist`. Returns what was bundled.
 */
export async function bundleBackendJs(runtimeDir, log = console.error) {
  const runtimeDist = path.join(runtimeDir, "node_modules", "@mokun", "runtime", "dist");
  const hostDist = path.join(runtimeDir, "host-dist");
  const runtimePackage = JSON.parse(
    readFileSync(path.join(runtimeDist, "..", "package.json"), "utf8")
  );
  const exportEntries = Object.values(runtimePackage.exports ?? {}).map((target) =>
    path.join(runtimeDist, "..", typeof target === "string" ? target : target.default)
  );
  const runtimeEntries = [...new Set([...exportEntries, ...findWorkerEntries(runtimeDist)])];
  for (const entry of runtimeEntries) {
    if (!existsSync(entry)) throw new Error(`bundle entry missing: ${entry}`);
  }

  const summary = [];
  for (const [label, entries, outbase] of [
    ["runtime", runtimeEntries, runtimeDist],
    ["host", [path.join(hostDist, "bin.js")], hostDist]
  ]) {
    const result = await esbuild.build(bundleOptions(entries, outbase));
    anchorOutputs(Object.keys(result.metafile.outputs), outbase);
    const inputs = Object.keys(result.metafile.inputs).length;
    const outputs = Object.keys(result.metafile.outputs).filter((f) => f.endsWith(".js")).length;
    summary.push({ label, entries: entries.length, inputs, outputs });
    log?.(`[bundle] ${label}: ${entries.length} entries, ${inputs} modules → ${outputs} files`);
  }
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const runtimeDir = process.argv[2];
  if (!runtimeDir) {
    console.error("usage: node scripts/bundle-backend-js.mjs <staged runtime dir>");
    process.exit(2);
  }
  await bundleBackendJs(path.resolve(runtimeDir));
}
