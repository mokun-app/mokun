#!/usr/bin/env node
/**
 * One owner for the import direction between the top-level folders of
 * `packages/runtime/src`: a folder may import folders of its own layer or a
 * lower one. A sub-folder a layer lists by name is a unit of its own. Imports that point upward, and folder pairs of one layer that
 * import each other, are frozen in
 * `packages/runtime/src/layering.baseline.json`; the lists only shrink.
 *
 *   node scripts/release/runtime-layering.mjs                    report
 *   node scripts/release/runtime-layering.mjs --write-baseline   rewrite the baseline
 *   (`npm run lint:layering:baseline`)
 */

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { importSpecifiers, inlineTypeImportSpecifiers, parseSource } from "./source-ast.mjs";

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const RUNTIME_SRC = path.join(REPO_ROOT, "packages/runtime/src");
export const LAYERING_BASELINE_PATH = path.join(RUNTIME_SRC, "layering.baseline.json");

/** Files directly in `src/` (the barrels and entry files): they may import everything. */
export const ENTRY_FOLDER = "(entry)";

/** Lowest layer first. Every folder of `src/` belongs to exactly one layer. */
export const RUNTIME_LAYERS = [
  { name: "foundation", folders: ["types", "utils", "platform", "contracts"] },
  {
    name: "models and access",
    folders: [
      "provider",
      "models",
      "local-engine",
      "embeddings",
      "image",
      "retrieval",
      "settings",
      "display-catalog"
    ]
  },
  {
    name: "domain services",
    folders: [
      "symbols",
      "scip",
      "memory",
      "project-state",
      "navigation",
      "hooks",
      "speech",
      "docsync",
      "diagnostics",
      "support",
      "workspace",
      "sandbox",
      "lsp",
      "debugger",
      "agent/dialect"
    ]
  },
  {
    name: "tools and surfaces",
    folders: [
      "tools",
      "tools/definitions",
      "permissions",
      "skills",
      "mcp",
      "checkpoints",
      "attachments",
      "project-knowledge",
      "chat",
      "sessions",
      "design",
      "app-help",
      "whiteboard",
      "whiteboard-editor",
      "agent/airlock",
      "agent/contracts",
      "agent/evidence",
      "agent/policy",
      "agent/presentation",
      "agent/project-map",
      "agent/provenance",
      "agent/side-call",
      "agent/workplan"
    ]
  },
  {
    // What acts on the layer below: the handlers run a tool call on the tool
    // knowledge and the planes; project administration creates, changes and
    // hands over chat and Design projects on chat storage and design knowledge.
    name: "tool execution and project administration",
    folders: ["tools/definitions/handlers", "projects"]
  },
  {
    name: "agent",
    folders: ["agent", "design-preview-agent", "import", "backup", "embeddings/calibration"]
  },
  {
    // One model turn after another: the loop runs on the agent base (turn
    // rules, tool registry, sub-agents, sessions) and nothing in the base
    // reads it.
    name: "agent loop",
    folders: ["agent/orchestrator"]
  },
  {
    // What starts and steers a run of the loop.
    name: "agent drive",
    folders: [
      "agent/composer",
      "agent/controller",
      "agent/event-bridge",
      "agent/agent-runs",
      "replay"
    ]
  },
  { name: "transport", folders: ["ipc", "mokun-mcp-server", "e2e"] },
  { name: "entry", folders: [ENTRY_FOLDER] }
];

const LAYER_INDEX = new Map(
  RUNTIME_LAYERS.flatMap((layer, index) => layer.folders.map((folder) => [folder, index]))
);

/** Layer index of a layered unit, or `undefined` when no layer lists it. */
export function layerOf(folder) {
  return LAYER_INDEX.get(folder);
}

/**
 * The layered unit a `src`-relative posix path belongs to: its top-level
 * folder, or the deepest sub-folder a layer lists by name (a plane under
 * `agent/` that tools build on, the tool handlers).
 */
export function folderOf(relPath) {
  const slash = relPath.indexOf("/");
  if (slash < 0) return ENTRY_FOLDER;
  let unit = relPath.slice(0, slash);
  for (let end = relPath.indexOf("/", slash + 1); end > 0; end = relPath.indexOf("/", end + 1)) {
    if (LAYER_INDEX.has(relPath.slice(0, end))) unit = relPath.slice(0, end);
  }
  return unit;
}

function walkSources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const abs = path.join(dir, name);
    if (statSync(abs).isDirectory()) walkSources(abs, out);
    else if (name.endsWith(".ts") && !name.endsWith(".d.ts") && !name.endsWith(".test.ts")) {
      out.push(abs);
    }
  }
  return out;
}

function resolveRelative(fromAbs, specifier, known) {
  const base = path.resolve(path.dirname(fromAbs), specifier);
  for (const candidate of [
    base.replace(/\.js$/, ".ts"),
    `${base}.ts`,
    path.join(base, "index.ts")
  ]) {
    if (known.has(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Every import between two product files of the runtime, as `src`-relative
 * posix paths. `kind` is `type` for `import type` and an inline
 * `import("./x.js").T`, else `value` (a deferred
 * `import()` loads the target as well).
 */
export function runtimeImportEdges(srcDir = RUNTIME_SRC) {
  const files = walkSources(srcDir);
  const known = new Set(files);
  const rel = (abs) => path.relative(srcDir, abs).split(path.sep).join("/");
  const edges = [];
  for (const abs of files) {
    const seen = new Set();
    const sf = parseSource(readFileSync(abs, "utf8"), abs);
    const inline = inlineTypeImportSpecifiers(sf).map(({ specifier }) => ({
      specifier,
      typeOnly: true
    }));
    for (const { specifier, typeOnly } of [...importSpecifiers(sf), ...inline]) {
      if (!specifier.startsWith(".")) continue;
      const target = resolveRelative(abs, specifier, known);
      if (!target || target === abs) continue;
      const kind = typeOnly ? "type" : "value";
      const key = `${kind} ${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from: rel(abs), to: rel(target), kind });
    }
  }
  return { files: files.map(rel), edges };
}

const edgeKey = (edge) => `${edge.from} -> ${edge.to}`;

/**
 * Splits edges by the layer rule. `value` and `type` list the edges whose
 * target sits in a higher layer than their source; a type edge is listed only
 * when the same pair has no value edge. `mutual` is `mutualFolderPairs`;
 * `unlayered` names folders no layer lists.
 */
export function upwardEdges(edges) {
  const unlayered = new Set();
  const value = new Set();
  const type = new Set();
  for (const edge of edges) {
    const fromFolder = folderOf(edge.from);
    const toFolder = folderOf(edge.to);
    const fromLayer = layerOf(fromFolder);
    const toLayer = layerOf(toFolder);
    if (fromLayer === undefined) unlayered.add(fromFolder);
    if (toLayer === undefined) unlayered.add(toFolder);
    if (fromLayer === undefined || toLayer === undefined || fromLayer >= toLayer) continue;
    (edge.kind === "type" ? type : value).add(edgeKey(edge));
  }
  for (const key of value) type.delete(key);
  return {
    value: [...value].sort(),
    type: [...type].sort(),
    mutual: mutualFolderPairs(edges),
    unlayered: [...unlayered].sort()
  };
}

/**
 * Folder pairs of one layer whose value imports run both ways, as `a <-> b`
 * in name order. Such a pair is one module in two folders.
 */
export function mutualFolderPairs(edges) {
  const directed = new Set();
  for (const edge of edges) {
    if (edge.kind !== "value") continue;
    const from = folderOf(edge.from);
    const to = folderOf(edge.to);
    if (from !== to && layerOf(from) !== undefined && layerOf(from) === layerOf(to)) {
      directed.add(`${from} ${to}`);
    }
  }
  const pairs = [];
  for (const key of directed) {
    const [from, to] = key.split(" ");
    if (from < to && directed.has(`${to} ${from}`)) pairs.push(`${from} <-> ${to}`);
  }
  return pairs.sort();
}

/** The upward edges of the runtime as it is on disk. */
export function measureLayering(srcDir = RUNTIME_SRC) {
  return upwardEdges(runtimeImportEdges(srcDir).edges);
}

function countBy(items, keyOf) {
  const counts = new Map();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function report() {
  const { files, edges } = runtimeImportEdges();
  const { value, type, mutual, unlayered } = upwardEdges(edges);
  const pairOf = (key) => {
    const [from, to] = key.split(" -> ");
    return `${folderOf(from)} -> ${folderOf(to)}`;
  };
  const lines = [
    `runtime files: ${files.length}, imports: ${edges.length}`,
    `upward value imports: ${value.length}, upward type-only imports: ${type.length}`,
    unlayered.length ? `folders without a layer: ${unlayered.join(", ")}` : "",
    "",
    "folder pairs of one layer that import each other:",
    ...mutual.map((pair) => `  ${pair}`),
    "",
    "upward value imports by folder pair:",
    ...countBy(value, pairOf).map(([pair, count]) => `  ${count}  ${pair}`),
    "",
    "most imported upward targets:",
    ...countBy(value, (key) => key.split(" -> ")[1])
      .slice(0, 40)
      .map(([target, count]) => `  ${count}  ${target}`),
    "",
    "files directly in a folder (no sub-folder):",
    ...countBy(
      files.filter((file) => file.split("/").length === 2),
      folderOf
    )
      .slice(0, 12)
      .map(([folder, count]) => `  ${count}  ${folder}/`)
  ];
  console.log(lines.filter((line, index) => line !== "" || lines[index - 1] !== "").join("\n"));
}

function main() {
  if (process.argv.includes("--write-baseline")) {
    const { value, type, mutual, unlayered } = measureLayering();
    if (unlayered.length) {
      console.error(`add these folders to RUNTIME_LAYERS first: ${unlayered.join(", ")}`);
      process.exitCode = 1;
      return;
    }
    writeFileSync(LAYERING_BASELINE_PATH, `${JSON.stringify({ value, type, mutual }, null, 2)}\n`);
    console.log(
      `wrote ${path.relative(REPO_ROOT, LAYERING_BASELINE_PATH)}: value=${value.length} type=${type.length} mutual=${mutual.length}`
    );
    return;
  }
  report();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
