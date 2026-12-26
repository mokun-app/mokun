import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { CheckpointManager } from "../../../checkpoints/checkpoint-manager.js";
import { MAX_SNAPSHOT_BYTES } from "../../../checkpoints/checkpoint-preimage.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { initializeSymbolIndex, reindexSymbolFile } from "../../../symbols/symbol-index.js";
import { webFetchPageFromContent } from "../../web/web-fetch-result.js";
import { parseToolArgumentsStrict } from "../../../agent/dialect/tool-arg-normalize.js";
import { extractWritePathsFromArgs } from "../../tool-effects.js";
import { extractUiDiff } from "../../workspace-write/diff-preview.js";
import { executeBuiltinTool, type BuiltinToolExecutorDeps } from "./builtin-tool-executor.js";
import { writeSucceeded } from "./tool-write-aftermath.js";
import { makeTempDirSync } from "@mokun/core/test-support";

// Keep rename on the deterministic tree-sitter path (no language server spawn).
vi.mock("../../../lsp/server-session.js", async () => {
  const actual = await vi.importActual<typeof import("../../../lsp/server-session.js")>(
    "../../../lsp/server-session.js"
  );
  return { ...actual, getLspClientForFile: vi.fn(async () => null) };
});

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tmpRoot(): string {
  const root = makeTempDirSync("mokun-write-plane-");
  roots.push(root);
  return root;
}

function deps(
  root: string,
  overrides: Partial<BuiltinToolExecutorDeps> = {}
): BuiltinToolExecutorDeps {
  return {
    workspaceRoot: root,
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    },
    ...overrides
  };
}

function call(name: string, args: unknown): ProviderToolCall {
  return {
    id: "call-1",
    type: "function",
    function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) }
  } as ProviderToolCall;
}

/** Workspace tree (files + dirs), excluding the checkpoint store. */
function snapshotTree(root: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string, rel: string) => {
    for (const name of readdirSync(dir).sort()) {
      if (rel === "" && name === ".mokun") continue;
      const abs = path.join(dir, name);
      const childRel = rel ? `${rel}/${name}` : name;
      if (lstatSync(abs).isDirectory()) {
        out.set(childRel, "<dir>");
        walk(abs, childRel);
      } else {
        out.set(childRel, readFileSync(abs, "utf8"));
      }
    }
  };
  walk(root, "");
  return out;
}

/** Changed files/dirs; parent directories a create made implicitly are not write subjects. */
function changedPaths(before: Map<string, string>, after: Map<string, string>): string[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  return [...keys]
    .filter((key) => before.get(key) !== after.get(key))
    .filter((key) => !(before.get(key) === undefined && after.get(key) === "<dir>"))
    .sort();
}

/** Rewind restores every original entry and removes every created file. */
function expectRestored(before: Map<string, string>, root: string): void {
  const after = snapshotTree(root);
  for (const [key, value] of before) expect(after.get(key), key).toBe(value);
  for (const [key, value] of after) {
    if (!before.has(key)) expect(value, `${key} left behind by rewind`).toBe("<dir>");
  }
}

function seed(root: string): void {
  mkdirSync(path.join(root, "src", "nested"), { recursive: true });
  writeFileSync(path.join(root, "a.ts"), "export const a = 1;\n");
  writeFileSync(path.join(root, "b.ts"), "export const b = 2;\n");
  writeFileSync(path.join(root, "src", "sym.ts"), "export function Foo() {\n  return 1;\n}\n");
  writeFileSync(path.join(root, "src", "nested", "c.ts"), "export const c = 3;\n");
}

describe("write-path shape parity — every accepted shape is checkpointed and rewinds", () => {
  const cases: Array<{ tool: string; args: unknown }> = [
    { tool: "workspace_delete", args: { path: "a.ts" } },
    { tool: "workspace_delete", args: { paths: "a.ts" } },
    { tool: "workspace_delete", args: { paths: '["a.ts","b.ts"]' } },
    { tool: "workspace_delete", args: { paths: ["a.ts", "b.ts"] } },
    { tool: "workspace_delete", args: JSON.stringify(JSON.stringify({ paths: "b.ts" })) },
    { tool: "workspace_delete", args: { path: "src", recursive: true } },
    { tool: "workspace_move", args: { from: "src", to: "lib" } },
    { tool: "workspace_move", args: { from: "a.ts", to: "b.ts", overwrite: true } },
    { tool: "workspace_create", args: { path: "new/file.ts", content: "x" } },
    { tool: "workspace_append", args: { path: "a.ts", content: "// more\n" } },
    { tool: "workspace_append", args: { path: "a.ts", from: "b.ts" } },
    {
      tool: "workspace_replace",
      args: { path: "a.ts", old_string: "a = 1", new_string: "a = 9" }
    },
    {
      tool: "workspace_replace",
      args: { edits: { path: "a.ts", old_string: "a = 1", new_string: "a = 9" } }
    },
    {
      tool: "workspace_replace",
      args: {
        edits: JSON.stringify([
          { path: "a.ts", old_string: "a = 1", new_string: "a = 9" },
          { path: "b.ts", old_string: "b = 2", new_string: "b = 8" }
        ])
      }
    },
    {
      tool: "workspace_replace_symbol",
      args: { file: "src/sym.ts", symbol: "Foo", text: "export function Foo() {\n  return 2;\n}" }
    },
    {
      tool: "workspace_replace_symbol",
      args: {
        replacements: {
          file: "src/sym.ts",
          symbol: "Foo",
          text: "export function Foo() {\n  return 3;\n}"
        }
      }
    }
  ];

  for (const { tool, args } of cases) {
    it(`${tool} ${typeof args === "string" ? args : JSON.stringify(args)}`, async () => {
      const root = tmpRoot();
      seed(root);
      const manager = new CheckpointManager(root);
      manager.beginRun("parity");
      const before = snapshotTree(root);

      const raw = typeof args === "string" ? args : JSON.stringify(args);
      const out = await executeBuiltinTool(
        deps(root, { checkpointManager: manager }),
        call(tool, args)
      );
      const after = snapshotTree(root);
      const changed = changedPaths(before, after);
      expect(changed.length, out).toBeGreaterThan(0);

      // The extracted subjects (same canonicalization the handler ran) cover
      // every path the handler actually changed.
      const parsed = parseToolArgumentsStrict(raw, { toolName: tool });
      expect(parsed.ok).toBe(true);
      const subjects = extractWritePathsFromArgs(tool, parsed.ok ? parsed.args : {});
      for (const changedPath of changed) {
        expect(
          subjects.some((s) => changedPath === s || changedPath.startsWith(`${s}/`)),
          `${changedPath} written but not a checkpoint subject (${subjects.join(", ")})`
        ).toBe(true);
      }

      manager.rewindLast();
      expectRestored(before, root);
    });
  }
});

describe("executor write plane", () => {
  it("copies a design page's linked design-system files next to it, checkpointed", async () => {
    const project = tmpRoot();
    const chat = path.join(project, "chats", "35d76c35-ca04-4e06-b60e-e89c676d9476");
    mkdirSync(path.join(project, "design-system", "fonts"), { recursive: true });
    mkdirSync(chat, { recursive: true });
    writeFileSync(
      path.join(project, ".mokun-chat-project.json"),
      JSON.stringify({ id: "p", design: { outputType: "website" } })
    );
    writeFileSync(path.join(project, "DESIGN.md"), "# Glass");
    writeFileSync(
      path.join(project, "design-system", "tokens.css"),
      '@font-face{font-family:"Brand";src:url("fonts/Brand.woff2")}:root{--bg:#fff}'
    );
    writeFileSync(path.join(project, "design-system", "fonts", "Brand.woff2"), "w");
    const manager = new CheckpointManager(chat);
    manager.beginRun("page");
    const out = await executeBuiltinTool(
      deps(chat, { checkpointManager: manager }),
      call("workspace_create", {
        path: "artifacts/home/index.html",
        content:
          '<!doctype html><html><head><link rel="stylesheet" href="design-system/tokens.css"></head><body>Hi</body></html>'
      })
    );
    expect(out).not.toMatch(/Brand\.woff2/);
    const pageDir = path.join(chat, "artifacts", "home");
    expect(readFileSync(path.join(pageDir, "design-system", "fonts", "Brand.woff2"), "utf8")).toBe(
      "w"
    );
    expect(existsSync(path.join(pageDir, "design-system", "tokens.css"))).toBe(true);
    manager.rewindLast();
    expect(existsSync(path.join(pageDir, "design-system", "tokens.css"))).toBe(false);
    expect(existsSync(path.join(pageDir, "index.html"))).toBe(false);
  });

  it("keeps a web read's research-ledger bookkeeping checkpointed but out of the UI diff", async () => {
    const root = tmpRoot();
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("fetch");
    const out = await executeBuiltinTool(
      deps(root, {
        checkpointManager: manager,
        chatDeliverableScope: { sessionId: "sess1" },
        webSearch: {
          search: async () => "",
          fetchUrl: async (url: string) =>
            webFetchPageFromContent(
              `# Harbour ferries\n\nThe winter timetable starts in November.`,
              url
            )
        }
      }),
      call("web_fetch", { url: "https://ferries.example/timetable" })
    );
    expect(extractUiDiff(out).uiDiff).toBeUndefined();
    expect(readFileSync(path.join(root, ".mokun", "research", "notes.md"), "utf8")).toContain(
      "winter timetable"
    );
    const recorded = manager.listRunFiles(runId).map((f) => f.relPath.split(path.sep).join("/"));
    expect(recorded).toContain(".mokun/research/notes.md");
  });

  it("reports each successful write to the deliverable note, post-redirect and workspace-relative", async () => {
    const root = tmpRoot();
    const noted: string[] = [];
    await executeBuiltinTool(
      deps(root, { noteDeliverableWrite: (p) => noted.push(p) }),
      call("workspace_create", { path: "artifacts/home/index.html", content: "<html></html>" })
    );
    await executeBuiltinTool(
      deps(root, { noteDeliverableWrite: (p) => noted.push(p) }),
      call("workspace_read", { path: "artifacts/home/index.html" })
    );
    expect(noted).toEqual(["artifacts/home/index.html"]);
  });

  it("recursive delete is checkpointed, says so honestly, and rewinds", async () => {
    const root = tmpRoot();
    seed(root);
    const manager = new CheckpointManager(root);
    manager.beginRun("rm");
    const before = snapshotTree(root);
    const out = JSON.parse(
      await executeBuiltinTool(
        deps(root, { checkpointManager: manager }),
        call("workspace_delete", { path: "src", recursive: true })
      )
    );
    expect(out.success).toBe(true);
    expect(out.note).toMatch(/checkpointed — Restore checkpoint/);
    expect(existsSync(path.join(root, "src"))).toBe(false);
    manager.rewindLast();
    expect(snapshotTree(root)).toEqual(before);
  });

  it("never claims a delete is checkpointed when no checkpoint sink is wired", async () => {
    const root = tmpRoot();
    seed(root);
    const out = JSON.parse(
      await executeBuiltinTool(deps(root), call("workspace_delete", { path: "a.ts" }))
    );
    expect(out.success).toBe(true);
    expect(out.note).toMatch(/not checkpointed/);
  });

  it("deletes a file of any size reversibly (relocated into the run, never copied)", async () => {
    const root = tmpRoot();
    // Sparse: over the copy cap without writing the bytes.
    const huge = path.join(root, "huge.bin");
    writeFileSync(huge, "");
    truncateSync(huge, MAX_SNAPSHOT_BYTES + 1);
    const manager = new CheckpointManager(root);
    manager.beginRun("rm huge");
    const out = JSON.parse(
      await executeBuiltinTool(
        deps(root, { checkpointManager: manager }),
        call("workspace_delete", { path: "huge.bin" })
      )
    );
    expect(out.success).toBe(true);
    expect(out.note).toMatch(/checkpointed — Restore checkpoint/);
    expect(existsSync(huge)).toBe(false);
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(lstatSync(huge).size).toBe(MAX_SNAPSHOT_BYTES + 1);
  });

  it("refuses to overwrite a file whose pre-image cannot be copied (fail closed)", async () => {
    const root = tmpRoot();
    const huge = path.join(root, "huge.bin");
    writeFileSync(huge, "");
    truncateSync(huge, MAX_SNAPSHOT_BYTES + 1);
    const manager = new CheckpointManager(root);
    manager.beginRun("overwrite huge");
    const out = JSON.parse(
      await executeBuiltinTool(
        deps(root, { checkpointManager: manager }),
        call("workspace_create", { path: "huge.bin", content: "small" })
      )
    );
    expect(out.success).toBe(false);
    expect(out.error).toMatch(/cannot be checkpointed/);
    expect(lstatSync(huge).size).toBe(MAX_SNAPSHOT_BYTES + 1);
  });

  it("rename across a directory scope checkpoints the edited files and reports them", async () => {
    const root = tmpRoot();
    mkdirSync(path.join(root, "src", "nested"), { recursive: true });
    const aPath = path.join(root, "src", "a.ts");
    const bPath = path.join(root, "src", "nested", "b.ts");
    writeFileSync(aPath, "export function oldName() {\n  return 1;\n}\n");
    writeFileSync(
      bPath,
      "export function oldName2() {\n  return 2;\n}\nexport function oldName() {}\n"
    );
    await initializeSymbolIndex(root);
    await reindexSymbolFile(root, aPath);
    await reindexSymbolFile(root, bPath);
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("rename");
    const before = snapshotTree(root);

    const out = JSON.parse(
      extractUiDiff(
        await executeBuiltinTool(
          deps(root, { checkpointManager: manager }),
          call("workspace_rename_symbol", {
            existing_symbol: "oldName",
            new_symbol: "newName",
            paths: "src"
          })
        )
      ).clean
    );
    expect(out.success, JSON.stringify(out)).toBe(true);
    const changed = changedPaths(before, snapshotTree(root));
    expect(changed.length).toBeGreaterThan(0);
    // Real edited files — never the scope directory.
    expect([...out.writtenPaths].sort()).toEqual(changed);
    const recorded = manager.listRunFiles(runId).map((f) => f.relPath.split(path.sep).join("/"));
    expect(recorded).not.toContain("src");
    for (const file of changed) expect(recorded).toContain(file);

    manager.rewindLast();
    expect(snapshotTree(root)).toEqual(before);
  });

  it("runs post-write evaluation only on files that still exist, on the paths the tools wrote", async () => {
    const root = tmpRoot();
    seed(root);
    const evaluateAfterWrite = vi.fn(async () => ({}));
    const codeRepairSession = {
      evaluateAfterWrite
    } as unknown as NonNullable<BuiltinToolExecutorDeps["codeRepairSession"]>;

    await executeBuiltinTool(
      deps(root, { codeRepairSession }),
      call("workspace_move", { from: "a.ts", to: "moved.ts" })
    );
    expect(evaluateAfterWrite.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      expect.objectContaining({ relativePath: "moved.ts" })
    ]);

    evaluateAfterWrite.mockClear();
    await executeBuiltinTool(
      deps(root, { codeRepairSession }),
      call("workspace_delete", { path: "b.ts" })
    );
    expect(evaluateAfterWrite).not.toHaveBeenCalled();

    evaluateAfterWrite.mockClear();
    const sessionId = "chat-session-1";
    await executeBuiltinTool(
      deps(root, { codeRepairSession, chatDeliverableScope: { sessionId }, sessionId }),
      call("workspace_create", { path: "artifacts/app.ts", content: "export const x = 1;\n" })
    );
    // The chat session folder is the workspace root: the evaluated path is the written one.
    expect(existsSync(path.join(root, "artifacts/app.ts"))).toBe(true);
    expect(evaluateAfterWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        relativePath: "artifacts/app.ts",
        postWriteContent: "export const x = 1;\n"
      })
    );
  });

  it("fails closed on unparseable arguments instead of running on defaults", async () => {
    const root = tmpRoot();
    const out = JSON.parse(
      await executeBuiltinTool(deps(root), call("workspace_bootstrap_stack", "{{{not json"))
    );
    expect(out.success).toBe(false);
    expect(out.error).toMatch(/not a valid JSON object/);
    expect(existsSync(path.join(root, ".mokun", "stack-bootstrap.json"))).toBe(false);
    expect(existsSync(path.join(root, "package.json"))).toBe(false);
  });

  it("never marks the run shell-active for git: it no longer rewrites the working tree", async () => {
    const root = tmpRoot();
    const markShellActivity = vi.fn();
    const sink = { recordBeforeWrite: vi.fn(), markShellActivity };
    for (const args of [{ action: "status" }, { action: "commit", message: "m" }]) {
      await executeBuiltinTool(deps(root, { checkpointManager: sink }), call("git", args));
    }
    expect(markShellActivity).not.toHaveBeenCalled();
  });

  it("never writes into a read-only root", async () => {
    const root = tmpRoot();
    const readOnly = tmpRoot();
    writeFileSync(path.join(readOnly, "ref.ts"), "export function Foo() {}\n");
    const d = deps(root, { readOnlyRoots: [readOnly] });

    const del = JSON.parse(
      await executeBuiltinTool(d, call("workspace_delete", { path: path.join(readOnly, "ref.ts") }))
    );
    expect(del.success).toBe(false);
    const move = JSON.parse(
      await executeBuiltinTool(
        d,
        call("workspace_move", { from: path.join(readOnly, "ref.ts"), to: "stolen.ts" })
      )
    );
    expect(move.success).toBe(false);
    const replaced = await executeBuiltinTool(
      d,
      call("workspace_replace_symbol", {
        path: path.join(readOnly, "ref.ts"),
        symbol: "Foo",
        text: "export function Foo() { return 1; }"
      })
    ).catch((error: Error) => error.message);
    expect(replaced).toMatch(/escapes workspace sandbox/);
    expect(readFileSync(path.join(readOnly, "ref.ts"), "utf8")).toBe("export function Foo() {}\n");
  });
});

describe("writeSucceeded", () => {
  it("reads a plain-text failure by its outcome prefix, not by the word Error", () => {
    expect(writeSucceeded("Error: path escapes workspace sandbox")).toBe(false);
    expect(writeSucceeded("Failed: nothing matched")).toBe(false);
    expect(writeSucceeded("Error handling notes written to docs/errors.md")).toBe(true);
    expect(writeSucceeded('{"success":false,"error":"x"}')).toBe(false);
    expect(writeSucceeded('{"success":true}')).toBe(true);
  });
});
