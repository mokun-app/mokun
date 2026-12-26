#!/usr/bin/env node
/**
 * Bundles the runtime's browser-side sources into string modules the runtime
 * embeds (the generated files are committed; a staleness test fails when one
 * is stale):
 *
 * - the whiteboard editor core (packages/runtime/src/whiteboard-editor) → one
 *   IIFE embedded into every whiteboard file and the Mac canvas page
 *   (`whiteboard-editor/bundle.test.ts`);
 * - the design preview agent (packages/runtime/src/design-preview-agent) → one
 *   IIFE the `?view=design` artifact route injects, plus the source of each
 *   page function (`page-functions.ts`, with its module helpers) the browser pane
 *   evaluates over CDP — one source for both (`design-preview-agent/bundle.test.ts`).
 *
 * The same agent is embedded in the Mac client (`DesignPreviewAgent.swift`,
 * between the GENERATED markers): the Mac runs it in a content world of its
 * own, out of the page's reach, instead of the copy the route injects.
 *
 *   npm run whiteboard:bundle   (same as npm run design-preview:bundle)
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WHITEBOARD_BUNDLE_ENTRY = path.join(
  root,
  "packages/runtime/src/whiteboard-editor/entry.ts"
);
export const WHITEBOARD_BUNDLE_OUTPUT = path.join(
  root,
  "packages/runtime/src/whiteboard/whiteboard-editor-bundle.generated.ts"
);

export const DESIGN_PREVIEW_AGENT_ENTRY = path.join(
  root,
  "packages/runtime/src/design-preview-agent/entry.ts"
);
/** The self-contained page-side function modules (no imports; each export runs by source). */
export const DESIGN_PREVIEW_PAGE_FUNCTION_MODULES = [
  "packages/runtime/src/design-preview-agent/page-functions.ts",
  "packages/runtime/src/design-preview-agent/page-overlays.ts"
].map((file) => path.join(root, file));
export const DESIGN_PREVIEW_AGENT_OUTPUT = path.join(
  root,
  "packages/runtime/src/tools/design-preview-agent-bundle.generated.ts"
);

export const DESIGN_PREVIEW_AGENT_SWIFT = path.join(
  root,
  "packages/swift-gui/Mokun/ViewModels/DesignPreviewAgent.swift"
);
const SWIFT_BEGIN = "// BEGIN GENERATED design-preview-agent (scripts/build-whiteboard-editor.mjs)";
const SWIFT_END = "// END GENERATED design-preview-agent";

/** `swiftSource` with the generated agent block (between the markers) replaced by `bundle`. */
export function spliceDesignPreviewAgentSwift(swiftSource, bundle) {
  if (bundle.includes("\n") || bundle.includes('"""#') || bundle.includes("\\#(")) {
    throw new Error("the agent bundle cannot be embedded in a Swift raw string literal");
  }
  const start = swiftSource.indexOf(SWIFT_BEGIN);
  const end = swiftSource.indexOf(SWIFT_END);
  if (start < 0 || end < start)
    throw new Error("DesignPreviewAgent.swift lost its GENERATED markers");
  const block =
    `${SWIFT_BEGIN}\n` +
    "/// The page agent (the IIFE the route injects), run in the preview's own content world.\n" +
    `let designPreviewAgentSource = #"""\n${bundle}\n"""#\n`;
  return swiftSource.slice(0, start) + block + swiftSource.slice(end);
}

async function buildIife(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: "iife",
    minify: true,
    platform: "browser",
    target: ["es2020", "safari15", "chrome100", "firefox100"],
    legalComments: "none",
    charset: "utf8",
    write: false,
    logLevel: "silent"
  });
  return result.outputFiles[0].text.trim();
}

export function buildWhiteboardEditorBundle() {
  return buildIife(WHITEBOARD_BUNDLE_ENTRY);
}

export function buildDesignPreviewAgentBundle() {
  return buildIife(DESIGN_PREVIEW_AGENT_ENTRY);
}

/**
 * Source of one page function as a function expression that needs nothing
 * outside itself: the export and the module helpers it uses, tree-shaken and
 * wrapped in a function of the same name.
 */
async function selfContainedSource(file, name) {
  const result = await build({
    stdin: {
      contents: `export { ${name} } from "./${path.basename(file)}";`,
      resolveDir: path.dirname(file),
      loader: "ts"
    },
    absWorkingDir: root,
    bundle: true,
    format: "esm",
    target: "es2020",
    charset: "utf8",
    legalComments: "none",
    write: false,
    logLevel: "silent"
  });
  const declarations = result.outputFiles[0].text.replace(/export \{[^}]*\};\s*$/, "").trimEnd();
  return `function ${name}(...args) {\n${declarations}\nreturn ${name}.apply(this, args);\n}`;
}

/** Source of every exported page function, keyed and ordered by name. */
export async function buildDesignPreviewPageFunctions() {
  const sources = {};
  for (const file of DESIGN_PREVIEW_PAGE_FUNCTION_MODULES) {
    const compiled = await transform(readFileSync(file, "utf8"), {
      loader: "ts",
      format: "esm",
      target: "es2020",
      charset: "utf8",
      legalComments: "none"
    });
    const module = await import(
      `data:text/javascript;base64,${Buffer.from(compiled.code).toString("base64")}`
    );
    for (const name of Object.keys(module)) {
      if (typeof module[name] !== "function") continue;
      if (name in sources) throw new Error(`page function ${name} is defined twice`);
      sources[name] = await selfContainedSource(file, name);
    }
  }
  return Object.fromEntries(Object.entries(sources).sort(([a], [b]) => a.localeCompare(b)));
}

/** The colours the page functions take as their `colors` argument (`overlay-colors.ts`). */
export async function buildDesignPreviewPageColors() {
  const compiled = await transform(
    readFileSync(
      path.join(root, "packages/runtime/src/design-preview-agent/overlay-colors.ts"),
      "utf8"
    ),
    { loader: "ts", format: "esm", target: "es2020", charset: "utf8", legalComments: "none" }
  );
  const module = await import(
    `data:text/javascript;base64,${Buffer.from(compiled.code).toString("base64")}`
  );
  return module.PAGE_OVERLAY_COLORS;
}

export function renderDesignPreviewModule(bundle, functions, colors) {
  return (
    "// GENERATED by scripts/build-whiteboard-editor.mjs — do not edit.\n" +
    "// Rebuild with `npm run design-preview:bundle` after changing packages/runtime/src/design-preview-agent.\n" +
    "/** The design preview agent (IIFE) the `?view=design` artifact route injects. */\n" +
    `export const DESIGN_PREVIEW_AGENT_BUNDLE = ${JSON.stringify(bundle)};\n` +
    "/** Source of each page function (`design-preview-agent/page-functions.ts`, `page-overlays.ts`), evaluated by the browser pane. */\n" +
    `export const DESIGN_PREVIEW_PAGE_FUNCTIONS = ${JSON.stringify(functions, null, 2)} as const;\n` +
    "/** The `colors` argument of the page functions (`design-preview-agent/overlay-colors.ts`). */\n" +
    `export const DESIGN_PREVIEW_PAGE_COLORS = ${JSON.stringify(colors, null, 2)} as const;\n`
  );
}

export function renderBundleModule(code) {
  return (
    "// GENERATED by scripts/build-whiteboard-editor.mjs — do not edit.\n" +
    "// Rebuild with `npm run whiteboard:bundle` after changing packages/runtime/src/whiteboard-editor.\n" +
    `export const WHITEBOARD_EDITOR_BUNDLE = ${JSON.stringify(code)};\n`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = await buildWhiteboardEditorBundle();
  writeFileSync(WHITEBOARD_BUNDLE_OUTPUT, renderBundleModule(code));
  console.log(
    `whiteboard editor bundle: ${(code.length / 1024).toFixed(1)} KiB → ${path.relative(root, WHITEBOARD_BUNDLE_OUTPUT)}`
  );
  const agent = await buildDesignPreviewAgentBundle();
  const functions = await buildDesignPreviewPageFunctions();
  const colors = await buildDesignPreviewPageColors();
  writeFileSync(DESIGN_PREVIEW_AGENT_OUTPUT, renderDesignPreviewModule(agent, functions, colors));
  writeFileSync(
    DESIGN_PREVIEW_AGENT_SWIFT,
    spliceDesignPreviewAgentSwift(readFileSync(DESIGN_PREVIEW_AGENT_SWIFT, "utf8"), agent)
  );
  console.log(
    `design preview agent: ${(agent.length / 1024).toFixed(1)} KiB + ${Object.keys(functions).length} page functions → ${path.relative(root, DESIGN_PREVIEW_AGENT_OUTPUT)}`
  );
}
