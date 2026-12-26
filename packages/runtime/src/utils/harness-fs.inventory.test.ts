/**
 * A runtime write below `<workspace>/.mokun/` creates its directories through
 * `openHarnessOwnedDir` (no link followed), and a workspace file that lands in
 * a prompt or in another project is read through `readPlainWorkspaceFile`.
 * `REVIEWED_MKDIR` is the shrink-only list of modules that still call mkdir for
 * a reason other than a workspace `.mokun` directory.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const MIGRATED_DIR_WRITERS = [
  "agent/contracts/store.ts",
  "agent/loop-scenarios/stream-recording-tap.ts",
  "tools/tool-result-archive.ts",
  "agent/project-map/project-map-store.ts",
  "agent/repo-context-map/repo-context-map-store.ts",
  "tools/session-worktree.ts",
  "agent/workplan/store.ts",
  "chat/artifact-comments.ts",
  "tools/artifact/artifact-lineage.ts",
  "projects/design-cover.ts",
  "projects/design-handoff.ts",
  "design/design-thumbnails.ts",
  "diagnostics/post-edit-diagnostics.ts",
  "mcp/effective-config-writer.ts",
  "scip/scip-indexer.ts",
  "tools/artifact/artifact-manifest.ts",
  "tools/definitions/handlers/web-collect-handler.ts",
  "tools/definitions/handlers/web-monitor-handler.ts",
  "tools/office-sidecar.ts",
  "agent/project-map/stack-marker.ts",
  "tools/stack-bootstrap/scaffold-utils.ts",
  "tools/web/web-research-ledger.ts",
  "tools/web/web-search-cache.ts",
  "tools/browser-pane/browser-pane-downloads.ts",
  "tools/browser-verify/verify-screenshots.ts",
  "tools/browser-pane/browser-pane-workflows.ts"
];

const RAW_WRITE_CALLS = new Set([
  "writeFile",
  "writeFileSync",
  "appendFile",
  "appendFileSync",
  "copyFile",
  "copyFileSync",
  "cp",
  "cpSync",
  "createWriteStream",
  "open",
  "openSync"
]);

/**
 * Raw write calls that stay in a migrated writer, each with why it never
 * follows a planted link. Shrink-only.
 */
const REVIEWED_RAW_WRITES = new Map<string, string>([
  [
    "agent/workplan/store.ts",
    "a restored plan is placed with flag `wx` (O_EXCL) after openHarnessOwnedDirSync, so an existing entry or link fails the write"
  ],
  [
    "tools/browser-pane/browser-pane-downloads.ts",
    "createWriteStream with flags `wx` (O_EXCL) fails on any existing entry, link included"
  ],
  [
    "diagnostics/post-edit-diagnostics.ts",
    "writeFile with flag `wx` on a fresh random temp name fails on any existing entry"
  ],
  [
    "tools/artifact/artifact-manifest.ts",
    "copyFile with COPYFILE_EXCL into the version folder fails on any existing entry"
  ],
  [
    "projects/design-handoff.ts",
    "cpSync copies the user's design system into a folder the handoff just recreated (rmSync + openHarnessOwnedDirSync); verbatimSymlinks keeps links as links"
  ]
]);

const WRITES_THROUGH_HARNESS_FS = "writes through harness-fs / writeFileAtomic*";
const REEXPORT = "barrel re-export, no path of its own";

/**
 * Modules that build a path from an exported `.mokun` constant, each with why
 * that use cannot follow a planted link. A module that starts using such a
 * constant must be reviewed and added. Shrink-only.
 */
const REVIEWED_MOKUN_CONSTANT_USERS = new Map<string, string>([
  ["agent/contracts/index.ts", REEXPORT],
  ["agent/contracts/store.ts", WRITES_THROUGH_HARNESS_FS],
  ["agent/project-map/index.ts", REEXPORT],
  ["agent/project-map/project-map-store.ts", WRITES_THROUGH_HARNESS_FS],
  ["scip/scip-indexer.ts", WRITES_THROUGH_HARNESS_FS],
  ["index-tools.ts", REEXPORT],
  ["index-utils.ts", REEXPORT],
  ["agent/orchestrator/explore-budget-policy.ts", "reads the path only to classify it"],
  [
    "sessions/session-scratch.ts",
    "names a session's .mokun/tmp folder; removes it only as a real directory when the chat closes"
  ],
  [
    "agent/workplan/store.ts",
    "writes through harness-fs; its rename moves a file within the opened dir"
  ],
  [
    "chat/chat-keep.ts",
    "moves a unit's own .mokun entries into the library; the lineage goes through writeLineage"
  ],
  ["projects/design-handoff.ts", "writes through harness-fs / writeFileAtomic*"],
  ["design/project-design-system.ts", "loads through readPlainWorkspaceFile"],
  [
    "agent/orchestrator/session-manifest.ts",
    "names the scratch folder in model-facing text, never opens it"
  ]
]);

const RAW_READ_CALLS = new Set([
  "readFile",
  "readFileSync",
  "createReadStream",
  "open",
  "openSync"
]);

/**
 * Raw read calls that stay in a module building a `.mokun` path, each with why
 * the file cannot be repo-controlled content that reaches the host. Shrink-only.
 */
const REVIEWED_RAW_READS = new Map<string, string>([
  [
    "agent/workplan/store.ts",
    "reads a staged restored plan below Mokun's own config dir (restored-workplans/), not a workspace file"
  ],
  [
    "chat/artifact-comments.ts",
    "chat library below Mokun's own state dir, not a cloned repository"
  ],
  [
    "tools/artifact/artifact-lineage.ts",
    "chat library below Mokun's own state dir, not a cloned repository"
  ],
  ["projects/design-cover.ts", "design units below the chat library, not a cloned repository"],
  ["design/design-thumbnails.ts", "design units below the chat library, not a cloned repository"],
  ["projects/design-handoff.ts", "owner marker of a folder the handoff itself owns"],
  ["diagnostics/post-edit-diagnostics.ts", "reads the file the agent just wrote, for diagnostics"],
  [
    "tools/artifact/artifact-manifest.ts",
    "artifact manifests of the chat library; the agent's own writes"
  ],
  [
    "tools/definitions/handlers/web-monitor-handler.ts",
    "snapshot beside the artifact the monitor wrote"
  ],
  ["tools/stack-bootstrap/scaffold-utils.ts", "reads the app's own shipped template files"],
  ["tools/office-sidecar.ts", "sha256 of the Office file itself, not the sidecar"],
  ["tools/web/web-search-cache.ts", "search cache below Mokun's own state dir"],
  ["tools/browser-pane/browser-pane-downloads.ts", "streams a download the browser pane saved"]
]);

const WORKSPACE_FILE_LOADERS = [
  "tools/project-instruction-read.ts",
  "tools/project-conventions.ts",
  "design/project-design-system.ts",
  "design/design-system-write.ts",
  "tools/browser-pane/browser-pane-workflows.ts"
];

/**
 * Modules that still call mkdir in a file that mentions `.mokun`, each with
 * why that mkdir is not a runtime write below a workspace's `.mokun`.
 * Shrink-only: a new module uses `openHarnessOwnedDir` instead.
 */
const REVIEWED_MKDIR = new Map<string, string>([
  [
    "mcp/mcp-server-manager.ts",
    "mkdir targets the user's config dir (bundled-removed list); the project's `.mokun` opens through harness-fs"
  ],
  [
    "models/kv-slot-endpoint-presence.ts",
    "mkdir targets ~/.mokun/run/endpoint-busy (the home run dir beside the leases), never a project"
  ],
  [
    "agent/sub-agent/sub-agent-worktree-entries.ts",
    "merge writer: every folder is lstat-checked by assertFolderInside; `.mokun` is only a refusal"
  ],
  [
    "agent/sub-agent/sub-agent-worktree.ts",
    "remaining mkdir fills a fresh git worktree; the `.mokun/worktrees` slot opens through harness-fs"
  ],
  [
    "backup/backup-project-state.ts",
    "mkdir targets the backup staging dir; `.mokun` names only the source files"
  ],
  [
    "chat/chat-keep.ts",
    "mkdir targets the library entry a unit moves to; the unit's `.mokun` entries move with it"
  ],
  [
    "workspace/chat-session-layout.ts",
    "mkdir creates the chat's own folders; `.mokun` only names the kept record's path"
  ],
  [
    "projects/design-chat-seed.ts",
    "mkdir targets the chat's artifacts folder; `.mokun` appears in a comment"
  ],
  [
    "chat/design-unit-copy.ts",
    "mkdir targets the copy destination; `.mokun` is filtered out of the copy"
  ],
  [
    "memory/memory-store.ts",
    "database below Mokun's own config dir (`~/.mokun`), not repo-controlled"
  ],
  [
    "project-knowledge/project-knowledge-index.ts",
    "mkdir only for an explicit caller-supplied dbPath; the default `.mokun` path opens through harness-fs"
  ],
  ["skills/skill-hook-snapshot.ts", "snapshots below Mokun's own config dir (`~/.mokun`)"],
  [
    "utils/skill-paths.ts",
    "mkdir targets the skill state root below Mokun's own config dir; `.mokun/skills*` are path getters"
  ],
  [
    "tools/artifact/artifact-save.ts",
    "remaining mkdir creates the artifact's own folder (validated by the caller, may be a library path); `.mokun` sidecars open through harness-fs"
  ],
  [
    "utils/atomic-write.ts",
    "generic helper whose callers validate the path; `.mokun` appears in a comment"
  ],
  [
    "settings/global-provider-settings.ts",
    "mkdir targets Mokun's own config dir; `.mokun/settings.json` appears in comments"
  ],
  ["image/image-paste-manager.ts", "remaining mkdir is the OS temp fallback without a workspace"]
]);

function productFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) return productFiles(abs);
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [abs] : [];
  });
}

function callsMkdir(source: string): boolean {
  const tree = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : "";
      if (name === "mkdir" || name === "mkdirSync") found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function rawWriteCalls(source: string): string[] {
  return callNames(source, RAW_WRITE_CALLS);
}

function callNames(source: string, names: Set<string>): string[] {
  const tree = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : "";
      if (names.has(name)) found.push(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

/** Exported constants whose value starts a path with `.mokun`, by defining module. */
function mokunPathConstants(): Map<string, string> {
  const owners = new Map<string, string>();
  for (const abs of productFiles(SRC)) {
    const source = readFileSync(abs, "utf8");
    const rel = path.relative(SRC, abs).split(path.sep).join("/");
    const tree = ts.createSourceFile(abs, source, ts.ScriptTarget.Latest, true);
    for (const statement of tree.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      if (!statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
        const text = declaration.initializer.getText(tree);
        if (/^[`"']\.mokun(?![\w-])|^path(\.posix)?\.join\(\s*[`"']\.mokun(?![\w-])/.test(text)) {
          owners.set(declaration.name.text, rel);
        }
      }
    }
  }
  return owners;
}

const mentionsHarnessDir = (source: string): boolean =>
  /"\.mokun"|\.mokun\/|HARNESS_DIR_NAME/.test(source);

describe("harness-owned directories and workspace file loads", () => {
  it("migrated writers create no directory themselves", () => {
    for (const rel of MIGRATED_DIR_WRITERS) {
      const source = readFileSync(path.join(SRC, rel), "utf8");
      expect(callsMkdir(source), rel).toBe(false);
      expect(source, rel).toContain("harness-fs.js");
    }
  });

  it("migrated writers write files only through writeFileAtomic* / appendHarnessOwnedFile", () => {
    const offenders: string[] = [];
    const used = new Set<string>();
    for (const rel of MIGRATED_DIR_WRITERS) {
      const calls = rawWriteCalls(readFileSync(path.join(SRC, rel), "utf8"));
      if (calls.length === 0) continue;
      if (REVIEWED_RAW_WRITES.has(rel)) used.add(rel);
      else offenders.push(`${rel}: ${[...new Set(calls)].join(", ")}`);
    }
    expect(offenders).toEqual([]);
    expect([...REVIEWED_RAW_WRITES.keys()].filter((rel) => !used.has(rel))).toEqual([]);
  });

  it("stack-bootstrap modules write no file and make no directory outside harness-fs", () => {
    const dir = path.join(SRC, "tools/stack-bootstrap");
    const offenders = productFiles(dir).flatMap((abs) => {
      const source = readFileSync(abs, "utf8");
      const calls = [...rawWriteCalls(source), ...(callsMkdir(source) ? ["mkdir"] : [])];
      return calls.length > 0 ? [`${path.relative(SRC, abs)}: ${calls.join(", ")}`] : [];
    });
    expect(offenders).toEqual([]);
  });

  it("a module that builds a path from an exported .mokun constant is reviewed", () => {
    const owners = mokunPathConstants();
    expect(owners.size).toBeGreaterThan(5);
    const users = new Set<string>();
    for (const abs of productFiles(SRC)) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      const source = readFileSync(abs, "utf8");
      for (const [name, owner] of owners) {
        if (owner !== rel && new RegExp(`\\b${name}\\b`).test(source)) users.add(rel);
      }
    }
    expect([...users].filter((rel) => !REVIEWED_MOKUN_CONSTANT_USERS.has(rel)).sort()).toEqual([]);
    expect([...REVIEWED_MOKUN_CONSTANT_USERS.keys()].filter((rel) => !users.has(rel))).toEqual([]);
  });

  it("a module that builds a .mokun path reads files only through readPlainWorkspaceFile", () => {
    const modules = new Set([...MIGRATED_DIR_WRITERS, ...REVIEWED_MOKUN_CONSTANT_USERS.keys()]);
    const offenders: string[] = [];
    const used = new Set<string>();
    for (const rel of modules) {
      const calls = callNames(readFileSync(path.join(SRC, rel), "utf8"), RAW_READ_CALLS);
      if (calls.length === 0) continue;
      if (REVIEWED_RAW_READS.has(rel)) used.add(rel);
      else offenders.push(`${rel}: ${[...new Set(calls)].join(", ")}`);
    }
    expect(offenders).toEqual([]);
    expect([...REVIEWED_RAW_READS.keys()].filter((rel) => !used.has(rel))).toEqual([]);
  });

  it("workspace-file loaders read through readPlainWorkspaceFile", () => {
    for (const rel of WORKSPACE_FILE_LOADERS) {
      const source = readFileSync(path.join(SRC, rel), "utf8");
      expect(source, rel).toMatch(/readPlainWorkspaceFile|openHarnessOwnedDir/);
    }
  });

  it("no new module makes a .mokun directory with a bare mkdir", () => {
    const offenders = new Set<string>();
    for (const abs of productFiles(SRC)) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      if (rel === "utils/harness-fs.ts") continue;
      const source = readFileSync(abs, "utf8");
      if (mentionsHarnessDir(source) && callsMkdir(source)) offenders.add(rel);
    }
    expect([...offenders].filter((rel) => !REVIEWED_MKDIR.has(rel))).toEqual([]);
    expect([...REVIEWED_MKDIR.keys()].filter((rel) => !offenders.has(rel))).toEqual([]);
  });
});

/**
 * Reads in the repo-context-map modules whose path is built from the workspace
 * root, each with why the path is not index-supplied. Shrink-only.
 */
const REVIEWED_MAP_READS = new Map<string, string>();

/** readFile-style calls whose first argument joins a non-literal onto `workspaceRoot`. */
function workspaceJoinReads(source: string): string[] {
  const tree = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const isJoinOnRoot = (node: ts.Expression): boolean =>
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "join" &&
    node.arguments.some((arg) => ts.isIdentifier(arg) && /root/i.test(arg.text)) &&
    node.arguments.some((arg) => !ts.isStringLiteralLike(arg));
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : "";
      const first = node.arguments[0];
      if (RAW_READ_CALLS.has(name) && first && (isJoinOnRoot(first) || ts.isIdentifier(first))) {
        found.push(name);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

/** Modules that read a user's file in order to write it back, or to address lines for an editor. */
const FILE_EDITORS = [
  "symbols/block-range.ts",
  "symbols/symbol-bridge.ts",
  "symbols/symbol-edit.ts",
  "tools/anchored-edit.ts",
  "tools/workspace/workspace-write.ts",
  "tools/workspace-write/replace-in-file.ts",
  "tools/workspace-write/patch.ts",
  "tools/workspace-write/replace-across-files.ts",
  "tools/workspace-write/transform-file.ts"
];

/** Calls to a `readFile*` function that name UTF-8 as the encoding. */
function fixedUtf8Reads(source: string): number {
  const tree = ts.createSourceFile("m.ts", source, ts.ScriptTarget.Latest, true);
  let found = 0;
  const namesUtf8 = (node: ts.Node): boolean =>
    (ts.isStringLiteralLike(node) && /^utf-?8$/i.test(node.text)) ||
    (ts.isObjectLiteralExpression(node) &&
      node.properties.some((p) => ts.isPropertyAssignment(p) && namesUtf8(p.initializer)));
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : "";
      if (name.startsWith("readFile") && node.arguments.some(namesUtf8)) found += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe("editor reads", () => {
  it("go through the text codec, never a fixed UTF-8 read", () => {
    const offenders = FILE_EDITORS.filter(
      (rel) => fixedUtf8Reads(readFileSync(path.join(SRC, rel), "utf8")) > 0
    );
    expect(offenders).toEqual([]);
  });
});

describe("repo context map reads", () => {
  it("a file read in the map modules goes through readPlainWorkspaceFile", () => {
    const dir = path.join(SRC, "agent/repo-context-map");
    const offenders: string[] = [];
    const used = new Set<string>();
    for (const abs of productFiles(dir)) {
      const rel = path.relative(SRC, abs).split(path.sep).join("/");
      const calls = workspaceJoinReads(readFileSync(abs, "utf8"));
      if (calls.length === 0) continue;
      if (REVIEWED_MAP_READS.has(rel)) used.add(rel);
      else offenders.push(`${rel}: ${[...new Set(calls)].join(", ")}`);
    }
    expect(offenders).toEqual([]);
    expect([...REVIEWED_MAP_READS.keys()].filter((rel) => !used.has(rel))).toEqual([]);
    expect(readFileSync(path.join(dir, "render.ts"), "utf8")).toContain("readPlainWorkspaceFile");
  });
});

describe("host readers fed by a request path", () => {
  const STATIC_SERVING_READERS = [
    "tools/workspace/workspace-static-server.ts",
    "tools/browser-verify/served-files.ts"
  ];

  it("static-serving resolvers refuse credential files through isServedCredentialPath", () => {
    for (const rel of STATIC_SERVING_READERS) {
      expect(readFileSync(path.join(SRC, rel), "utf8"), rel).toContain("isServedCredentialPath");
    }
  });

  it("a request-path read in the serving modules goes through a resolver", () => {
    const serving = [
      "tools/workspace/workspace-static-server.ts",
      "tools/browser-verify/artifact-page.ts",
      "tools/artifact/design-content-key.ts"
    ];
    for (const rel of serving) {
      const source = readFileSync(path.join(SRC, rel), "utf8");
      const reads = callNames(source, RAW_READ_CALLS).length;
      if (reads === 0) continue;
      expect(source, rel).toMatch(/resolveServedFile\(/);
    }
  });
});
