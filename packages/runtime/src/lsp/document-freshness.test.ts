import { readFileSync, writeFileSync } from "node:fs";
import { readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { getSymbolIndexStore } from "../symbols/symbol-index.js";
import { LspClient } from "./client.js";
import { applySymbolRenameWithLsp } from "./rename.js";
import { getLspClientForFile } from "./server-session.js";
import type { DetectedServer } from "../contracts/lsp-types.js";

vi.mock("./server-session.js", () => ({ getLspClientForFile: vi.fn(() => null) }));

/** A server that answers from the text it was sent, and from disk for documents it was not. */
const fake = vi.hoisted(() => ({
  documents: new Map<string, string>(),
  log: [] as string[],
  workspaceFiles: [] as string[],
  /** What the server still believes a never-opened file holds. */
  cached: new Map<string, string>(),
  whileAnswering: null as null | (() => void)
}));

vi.mock("./jsonrpc-stdio.js", () => ({
  LSP_REQUEST_PRIOR_MS: 1_000,
  JsonRpcStdioTransport: class {
    isClosed = false;
    onNotification(): void {}
    onRequest(): void {}
    spawn(): void {}
    kill(): void {}
    async shutdown(): Promise<void> {
      fake.documents.clear();
    }
    notify(method: string, params?: Record<string, any>): void {
      const uri = params?.textDocument?.uri as string | undefined;
      if (!uri) return;
      fake.log.push(`${method.split("/")[1]} ${path.basename(fileURLToPath(uri))}`);
      if (method.endsWith("didOpen")) fake.documents.set(uri, params!.textDocument.text);
      if (method.endsWith("didChange")) fake.documents.set(uri, params!.contentChanges[0].text);
      if (method.endsWith("didClose")) fake.documents.delete(uri);
    }
    async request(method: string, params: Record<string, any>): Promise<unknown> {
      if (method === "initialize") return {};
      fake.log.push(method.split("/")[1]!);
      if (method !== "textDocument/rename") return null;
      const uris = new Set([
        ...fake.documents.keys(),
        ...fake.workspaceFiles.map((file) => pathToFileURL(file).href)
      ]);
      const changes: Record<string, unknown[]> = {};
      for (const uri of uris) {
        const text =
          fake.documents.get(uri) ??
          fake.cached.get(uri) ??
          readFileSync(fileURLToPath(uri), "utf8");
        changes[uri] = text.split("\n").flatMap((line, row) =>
          [...line.matchAll(/oldName/g)].map((match) => ({
            range: {
              start: { line: row, character: match.index },
              end: { line: row, character: match.index + "oldName".length }
            },
            newText: params.newName
          }))
        );
      }
      fake.whileAnswering?.();
      return { changes };
    }
  }
}));

const VERSION_A = "export const oldName = 1;\nconsole.log(oldName);\n";
const VERSION_B = `// added by another writer\n\n${VERSION_A}`;

async function workspace(): Promise<{ root: string; file: string; client: LspClient }> {
  const root = await makeTempDir("mokun-lsp-fresh-");
  const file = path.join(root, "sample.ts");
  await writeFile(file, VERSION_A, "utf8");
  const server: DetectedServer = {
    id: "fake",
    workspaceRoot: root,
    commandPath: process.execPath,
    config: { command: process.execPath, fileTypes: [".ts"], rootMarkers: [] }
  };
  await getSymbolIndexStore(root).initialize(root);
  await getSymbolIndexStore(root).whenScanned();
  // No idle reaping: the documents under test must stay open for the whole case.
  const client = new LspClient(server, { set: () => null, clear: () => {} });
  vi.mocked(getLspClientForFile).mockReturnValue(client);
  return { root, file, client };
}

beforeEach(() => {
  fake.documents.clear();
  fake.log.length = 0;
  fake.workspaceFiles.length = 0;
  fake.cached.clear();
  fake.whileAnswering = null;
});

describe("documents the server holds follow the disk", () => {
  it("syncs a changed file before asking for a rename and applies the edits to its current text", async () => {
    const { root, file, client } = await workspace();
    const other = path.join(root, "other.ts");
    await writeFile(other, VERSION_A, "utf8");
    await client.openDocument(other, VERSION_A);
    await writeFile(other, VERSION_B, "utf8");

    const result = await applySymbolRenameWithLsp(root, "oldName", "bar", ["."], (rel) => rel);

    expect(result?.results.every((entry) => entry.success)).toBe(true);
    expect(await readFile(other, "utf8")).toBe(VERSION_B.replaceAll("oldName", "bar"));
    expect(await readFile(file, "utf8")).toBe(VERSION_A.replaceAll("oldName", "bar"));
    expect(fake.log.indexOf("didChange other.ts")).toBeGreaterThan(-1);
    expect(fake.log.indexOf("didChange other.ts")).toBeLessThan(fake.log.indexOf("rename"));
  });

  it("writes nothing when a file changes while the server answers", async () => {
    const { root, file, client } = await workspace();
    const other = path.join(root, "other.ts");
    await writeFile(other, VERSION_A, "utf8");
    await client.openDocument(other, VERSION_A);
    fake.whileAnswering = () => writeFileSync(other, VERSION_B, "utf8");

    const result = await applySymbolRenameWithLsp(root, "oldName", "bar", ["."], (rel) => rel);

    expect(result?.occurrenceCount).toBe(0);
    expect(result?.results.every((entry) => !entry.success)).toBe(true);
    expect(result?.results[0]?.message).toContain("changed");
    expect(await readFile(file, "utf8")).toBe(VERSION_A);
    expect(await readFile(other, "utf8")).toBe(VERSION_B);
  });

  it("renames in files the server reads from disk itself", async () => {
    const { root } = await workspace();
    const other = path.join(root, "other.ts");
    await writeFile(other, VERSION_B, "utf8");
    fake.workspaceFiles.push(other);

    const result = await applySymbolRenameWithLsp(root, "oldName", "bar", ["."], (rel) => rel);

    expect(result?.occurrenceCount).toBe(4);
    expect(await readFile(other, "utf8")).toBe(VERSION_B.replaceAll("oldName", "bar"));
  });

  it("sends a file the server cached before using its positions", async () => {
    const { root } = await workspace();
    const other = path.join(root, "other.ts");
    await writeFile(other, VERSION_B, "utf8");
    fake.workspaceFiles.push(other);
    fake.cached.set(pathToFileURL(other).href, VERSION_A);

    const result = await applySymbolRenameWithLsp(root, "oldName", "bar", ["."], (rel) => rel);

    expect(result?.results.filter((entry) => !entry.success)).toEqual([]);
    expect(await readFile(other, "utf8")).toBe(VERSION_B.replaceAll("oldName", "bar"));
  });

  it("renames files with a byte-order mark or a legacy encoding and keeps both", async () => {
    const { root, file, client } = await workspace();
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    await writeFile(file, Buffer.concat([bom, Buffer.from(VERSION_A)]));
    const held = path.join(root, "held.ts");
    const unopened = path.join(root, "unopened.ts");
    const legacy = 'const caf\u00e9 = "gr\u00fcn" + oldName;\n';
    await writeFile(held, "const stale = oldName;\n", "utf8");
    await client.openDocument(held, "const stale = oldName;\n");
    await writeFile(held, legacy, "latin1");
    await writeFile(unopened, legacy, "latin1");
    fake.workspaceFiles.push(unopened);

    const result = await applySymbolRenameWithLsp(root, "oldName", "bar", ["."], (rel) => rel);

    expect(result?.results.filter((entry) => !entry.success)).toEqual([]);
    expect(result?.occurrenceCount).toBe(4);
    expect(await readFile(file)).toEqual(
      Buffer.concat([bom, Buffer.from(VERSION_A.replaceAll("oldName", "bar"))])
    );
    const renamed = Buffer.from(legacy.replace("oldName", "bar"), "latin1");
    expect(await readFile(held)).toEqual(renamed);
    expect(await readFile(unopened)).toEqual(renamed);
    expect([...fake.documents.values()].sort()).toEqual([legacy, legacy, VERSION_A].sort());
  });

  it.each(["getDefinition", "getReferences", "getHover"] as const)(
    "syncs changed and closes deleted documents before %s",
    async (method) => {
      const { root, file, client } = await workspace();
      const gone = path.join(root, "gone.ts");
      await writeFile(gone, VERSION_A, "utf8");
      await client.openDocument(file, VERSION_A);
      await client.openDocument(gone, VERSION_A);
      await writeFile(file, VERSION_B, "utf8");
      await unlink(gone);
      fake.log.length = 0;

      await client[method](file, 1, 14);

      expect(fake.log.slice(0, -1).sort()).toEqual([
        "didChange sample.ts",
        "didClose gone.ts",
        "didSave sample.ts"
      ]);
      expect([...fake.documents.values()]).toEqual([VERSION_B]);
    }
  );
});
