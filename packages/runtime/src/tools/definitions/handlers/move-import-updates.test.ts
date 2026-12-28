import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "../../../checkpoints/checkpoint-manager.js";
import { shutdownWorkspaceLsp } from "../../../lsp/server-session.js";
import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { webFetchPageFromContent } from "../../web/web-fetch-result.js";
import { extractUiDiff } from "../../workspace-write/diff-preview.js";
import { executeBuiltinTool } from "./builtin-tool-executor.js";

const ROUTES = 'import { lamp } from "./lamp";\nexport const route = lamp;\n';
const LAMP = 'import { bulb } from "./bulb";\nexport const lamp = bulb;\n';
const BULB = "export const bulb = 40;\n";

/**
 * Answers `workspace/willRenameFiles` with one edit per file that imports the
 * moved module: the quoted path on its first line becomes the given one.
 */
const STUB_SERVER = `#!${process.execPath}
const fs = require("node:fs");
const send = (m) => { const b = JSON.stringify({ jsonrpc: "2.0", ...m }); process.stdout.write("Content-Length: " + Buffer.byteLength(b) + "\\r\\n\\r\\n" + b); };
let buf = "";
process.stdin.on("data", (chunk) => {
  buf += chunk;
  for (;;) {
    const start = buf.indexOf("\\r\\n\\r\\n");
    if (start < 0) return;
    const len = Number(/Content-Length: (\\d+)/i.exec(buf.slice(0, start))[1]);
    if (buf.length < start + 4 + len) return;
    const msg = JSON.parse(buf.slice(start + 4, start + 4 + len));
    buf = buf.slice(start + 4 + len);
    if (msg.method === "initialize") send({ id: msg.id, result: { capabilities: { workspace: { fileOperations: { willRename: {} } } } } });
    else if (msg.method === "workspace/willRenameFiles") {
      const root = process.cwd();
      const changes = {};
      for (const [rel, to] of [["routes.ts", "./rooms/lamp"], ["lamp.ts", "../bulb"]]) {
        const line = fs.readFileSync(root + "/" + rel, "utf8").split("\\n")[0];
        const from = line.indexOf('"') + 1;
        changes[require("node:url").pathToFileURL(root + "/" + rel).href] = [{ range: { start: { line: 0, character: from }, end: { line: 0, character: line.lastIndexOf('"') } }, newText: to }];
      }
      send({ id: msg.id, result: { changes } });
    } else if (msg.id !== undefined && msg.method) send({ id: msg.id, result: null });
  }
});`;

const roots: string[] = [];

function project(): string {
  // The stub answers with physical paths, as servers do.
  const root = realpathSync(makeTempDirSync("mokun-move-imports-"));
  roots.push(root);
  writeFileSync(path.join(root, "package.json"), "{}");
  writeFileSync(path.join(root, "tsconfig.json"), '{"compilerOptions":{"strict":true}}');
  writeFileSync(path.join(root, "routes.ts"), ROUTES);
  writeFileSync(path.join(root, "lamp.ts"), LAMP);
  writeFileSync(path.join(root, "bulb.ts"), BULB);
  return root;
}

function stubbedProject(): string {
  const root = project();
  const bin = path.join(root, "node_modules", ".bin", "typescript-language-server");
  mkdirSync(path.dirname(bin), { recursive: true });
  writeFileSync(bin, STUB_SERVER);
  chmodSync(bin, 0o755);
  return root;
}

const read = (root: string, rel: string): string => readFileSync(path.join(root, rel), "utf8");

async function run(
  root: string,
  name: string,
  args: Record<string, unknown>,
  checkpointManager?: CheckpointManager
): Promise<string> {
  const deps = {
    workspaceRoot: root,
    sessionId: path.basename(root),
    webSearch: {
      search: async () => "",
      fetchUrl: async () => webFetchPageFromContent("", "http://fixture.local")
    },
    ...(checkpointManager ? { checkpointManager } : {})
  };
  const call = {
    id: "call-1",
    type: "function",
    function: { name, arguments: JSON.stringify(args) }
  } as ProviderToolCall;
  return extractUiDiff(await executeBuiltinTool(deps, call)).clean;
}

async function move(
  root: string,
  args: Record<string, unknown>,
  checkpointManager?: CheckpointManager
): Promise<Record<string, unknown>> {
  const full = { from: "lamp.ts", to: "rooms/lamp.ts", ...args };
  const clean = await run(root, "workspace_move", full, checkpointManager);
  return JSON.parse(clean.slice(clean.indexOf("{")).split("\n")[0]!) as Record<string, unknown>;
}

afterEach(async () => {
  for (const root of roots.splice(0)) await shutdownWorkspaceLsp(root);
});

describe("workspace_move with update_imports", () => {
  it("rewrites the importers and the moved file's own imports", async () => {
    const root = stubbedProject();
    const result = await move(root, { update_imports: ["."] });
    expect(result.success, JSON.stringify(result)).toBe(true);
    expect(read(root, "routes.ts")).toBe(ROUTES.replace("./lamp", "./rooms/lamp"));
    expect(read(root, "rooms/lamp.ts")).toBe(LAMP.replace("./bulb", "../bulb"));
    expect(existsSync(path.join(root, "lamp.ts"))).toBe(false);
    expect(result.writtenPaths).toEqual(["lamp.ts", "rooms/lamp.ts", "routes.ts"]);
  });

  it("is undone as a whole by a checkpoint restore", async () => {
    const root = stubbedProject();
    const manager = new CheckpointManager(root);
    manager.beginRun("move the lamp");
    await move(root, { update_imports: ["."] }, manager);
    manager.rewindLast();
    expect(read(root, "routes.ts")).toBe(ROUTES);
    expect(read(root, "lamp.ts")).toBe(LAMP);
    expect(existsSync(path.join(root, "rooms", "lamp.ts"))).toBe(false);
  });

  it("moves nothing when an importer lies outside the given scope", async () => {
    const root = stubbedProject();
    const result = await move(root, { update_imports: ["rooms"] });
    expect(result.success).toBe(false);
    expect(result.error).toContain("routes.ts");
    expect(read(root, "lamp.ts")).toBe(LAMP);
    expect(read(root, "routes.ts")).toBe(ROUTES);
  });

  it("without a scope moves only and names the files that broke", async () => {
    const root = stubbedProject();
    const result = await move(root, {});
    expect(result.success, JSON.stringify(result)).toBe(true);
    expect(result.imports).toContain("routes.ts");
    expect(read(root, "routes.ts")).toBe(ROUTES);
    expect(read(root, "rooms/lamp.ts")).toBe(LAMP);
  });

  it("puts the imports back when the move itself fails", async () => {
    const root = stubbedProject();
    writeFileSync(path.join(root, "rooms"), "a file where the folder should be");
    const result = await move(root, { update_imports: ["."] });
    expect(result.success).toBe(false);
    expect(read(root, "routes.ts")).toBe(ROUTES);
    expect(read(root, "lamp.ts")).toBe(LAMP);
  });

  it("says so when no language server can answer", async () => {
    const root = project();
    writeFileSync(path.join(root, "notes.md"), "# Notes\n");
    const result = await move(root, {
      from: "notes.md",
      to: "docs/notes.md",
      update_imports: ["."]
    });
    expect(result.success, JSON.stringify(result)).toBe(true);
    expect(result.imports).toContain("no installed language server");
  });
});
