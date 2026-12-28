// Bundles the client and the shared view models it reuses.
//
//   node apps/tui/build.mjs
//     dist/main.mjs, packages stay external (a checkout with node_modules).
//   node apps/tui/build.mjs --standalone <dir> [--platform <p>] [--arch <a>]
//     <dir>/main.mjs with everything inside, for `<runtime dir>/tui-dist` beside
//     `host-dist`, plus the pictures and the target's native helper.
import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { build } from "esbuild";

const APP_DIR = fileURLToPath(new URL(".", import.meta.url));
const SHEBANG = "#!/usr/bin/env node";

// Bundled CommonJS calls `require`, and the client finds the runtime by path.
const STANDALONE_BANNER = [
  SHEBANG,
  'import { createRequire as __mokunCreateRequire } from "node:module";',
  'import { fileURLToPath as __mokunFileURLToPath } from "node:url";',
  "const require = __mokunCreateRequire(import.meta.url);",
  'process.env.MOKUN_TUI_HOST_BIN ||= __mokunFileURLToPath(new URL("../host-dist/bin.js", import.meta.url));'
].join("\n");

const BASE_OPTIONS = {
  absWorkingDir: APP_DIR,
  entryPoints: ["src/main.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22"
};

/** The sources name the pictures from `dist/`; standalone they sit inside the output folder. */
const picturesBesideBundle = {
  name: "pictures-beside-bundle",
  setup(esbuild) {
    esbuild.onLoad({ filter: /[\\/]ui[\\/](pet|home)\.ts$/ }, (args) => {
      const source = readFileSync(args.path, "utf8");
      const contents = source.replace("`../assets/", "`./assets/");
      if (contents === source) throw new Error(`${args.path} no longer names ../assets/`);
      return { contents, loader: "ts" };
    });
  }
};

/** pi-tui looks for its helper beside the running module (`native-module-path.js`). */
function copyNativeHelper(outDir, platform, arch) {
  const entry = fileURLToPath(import.meta.resolve("@earendil-works/pi-tui"));
  const relative = path.join("native", platform, "prebuilds", `${platform}-${arch}`);
  const source = path.join(path.dirname(entry), "..", relative);
  if (!existsSync(source)) throw new Error(`pi-tui has no native helper for ${platform}-${arch}`);
  cpSync(source, path.join(outDir, relative), { recursive: true });
}

export async function buildStandalone({
  outDir,
  platform = process.platform,
  arch = process.arch
}) {
  const target = path.resolve(outDir);
  rmSync(target, { recursive: true, force: true });
  const result = await build({
    ...BASE_OPTIONS,
    outfile: path.join(target, "main.mjs"),
    banner: { js: STANDALONE_BANNER },
    // Bundled libraries pick their development build when this is unset.
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [picturesBesideBundle],
    metafile: true,
    logLevel: "warning"
  });
  cpSync(path.join(APP_DIR, "assets"), path.join(target, "assets"), { recursive: true });
  copyNativeHelper(target, platform, arch);
  return result.metafile;
}

async function main() {
  const { values } = parseArgs({
    options: {
      standalone: { type: "string" },
      platform: { type: "string" },
      arch: { type: "string" }
    }
  });
  if (values.standalone) {
    const { platform, arch } = values;
    await buildStandalone({ outDir: values.standalone, platform, arch });
    return;
  }
  await build({
    ...BASE_OPTIONS,
    outfile: "dist/main.mjs",
    packages: "external",
    banner: { js: SHEBANG }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
