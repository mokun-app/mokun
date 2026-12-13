import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { INITIAL_CHAT_STORE_VIEW } from "./chat-store-view.js";
import {
  INITIAL_CHAT_STREAM_STATE,
  PATCHABLE_SCALAR_KEYS,
  SNAPSHOT_SCALAR_KEYS
} from "./chat-stream-reducer.js";
import { PATCH_DELTA_KEYS, SNAPSHOT_KEY_OWNERS } from "./snapshot-key-ownership.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..");
const IPC = join(HERE, "../../../../packages/runtime/src/ipc");
const CONTRACT = join(HERE, "../../../../contracts/agent-state-patchable-keys.json");

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
}

/** Member names of an interface, following `extends` across the ipc directory. */
function interfaceKeys(name: string): string[] {
  for (const file of readdirSync(IPC).filter((f) => f.endsWith(".ts") && !f.includes(".test."))) {
    const keys: string[] = [];
    let found = false;
    const visit = (node: ts.Node): void => {
      if (ts.isInterfaceDeclaration(node) && node.name.text === name) {
        found = true;
        for (const member of node.members) {
          if (member.name) keys.push(member.name.getText());
        }
        for (const clause of node.heritageClauses ?? []) {
          for (const type of clause.types) keys.push(...interfaceKeys(type.expression.getText()));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(parse(join(IPC, file)));
    if (found) return keys;
  }
  throw new Error(`interface ${name} not found under ${IPC}`);
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "test" ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Identifier and string-literal names used by views, excluding the owners that only store a key. */
function viewReferencedNames(): Set<string> {
  const skip = new Set(["chat-stream-reducer.ts", "snapshot-key-ownership.ts"]);
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) names.add(node.text);
    ts.forEachChild(node, visit);
  };
  for (const file of sourceFiles(SRC)) {
    if (skip.has(relative(SRC, file).split("/").pop() ?? "")) continue;
    visit(parse(file));
  }
  return names;
}

const snapshotKeys = interfaceKeys("StateSnapshot");
const contractKeys = (JSON.parse(readFileSync(CONTRACT, "utf8")) as { keys: string[] }).keys;
const scalarKeys: readonly string[] = [...PATCHABLE_SCALAR_KEYS, ...SNAPSHOT_SCALAR_KEYS];

describe("snapshot key ownership", () => {
  it("enumerates the runtime snapshot", () => {
    expect(snapshotKeys.length).toBeGreaterThan(60);
    expect(new Set(snapshotKeys).size).toBe(snapshotKeys.length);
  });

  it("decides every runtime snapshot key (read it, or say why not)", () => {
    const undecided = snapshotKeys.filter((key) => !(key in SNAPSHOT_KEY_OWNERS));
    expect(undecided, `add a row per key to snapshot-key-ownership.ts: ${undecided}`).toEqual([]);
    const stale = Object.keys(SNAPSHOT_KEY_OWNERS).filter((key) => !snapshotKeys.includes(key));
    expect(stale, `rows for keys the runtime no longer sends: ${stale}`).toEqual([]);
  });

  it("points every row at a real owner", () => {
    for (const [key, owner] of Object.entries(SNAPSHOT_KEY_OWNERS)) {
      if (owner.kind === "scalar") {
        expect(owner.key, key).toBe(key);
        expect(scalarKeys, key).toContain(owner.key);
      } else if (owner.kind === "stream") {
        expect(Object.keys(INITIAL_CHAT_STREAM_STATE), key).toContain(owner.field);
      } else if (owner.kind === "view") {
        expect(Object.keys(INITIAL_CHAT_STORE_VIEW), key).toContain(owner.field);
      } else if (owner.kind === "notShown") {
        if (owner.storedIn)
          expect(Object.keys(INITIAL_CHAT_STREAM_STATE), key).toContain(owner.storedIn);
        expect(owner.reason.trim().length, key).toBeGreaterThan(10);
      }
    }
  });

  it("reads every claimed key somewhere outside the reducer", () => {
    const referenced = viewReferencedNames();
    const unread = Object.entries(SNAPSHOT_KEY_OWNERS)
      .filter(
        ([, owner]) => owner.kind === "scalar" || owner.kind === "stream" || owner.kind === "view"
      )
      .map(([key, owner]) => [
        key,
        "key" in owner ? owner.key : "field" in owner ? owner.field : key
      ])
      .filter(([, name]) => !referenced.has(name as string))
      .map(([key]) => key);
    expect(unread, `claimed as read but no view references them: ${unread}`).toEqual([]);
  });

  it("applies every patchable wire key", () => {
    const handled = (key: string): boolean =>
      scalarKeys.includes(key) ||
      PATCH_DELTA_KEYS.includes(key) ||
      SNAPSHOT_KEY_OWNERS[key]?.kind === "stream" ||
      (SNAPSHOT_KEY_OWNERS[key] as { storedIn?: string } | undefined)?.storedIn !== undefined;
    const dropped = contractKeys.filter((key) => !handled(key));
    expect(dropped, `patch keys the reducer ignores: ${dropped}`).toEqual([]);
    const unknown = PATCHABLE_SCALAR_KEYS.filter((key) => !contractKeys.includes(key));
    expect(unknown, `reducer scalars the runtime never patches: ${unknown}`).toEqual([]);
  });
});
