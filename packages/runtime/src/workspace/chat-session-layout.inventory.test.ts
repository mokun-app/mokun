/**
 * Ratchet: a chat session's folder IS its workspace root (`chat-session-layout.ts`).
 *
 * No logical → physical path virtualization (`artifacts/` →
 * `chats/<sessionId>/artifacts/`): a mapping layer makes every tool translate in
 * both directions and leak the physical path, so the model loses its own
 * artifacts. Only the layout owner may spell the `chats/` segment.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { allNodes, parseSource, stringLiterals } from "../../../../scripts/release/source-ast.mjs";

const RUNTIME_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_SRC = path.resolve(RUNTIME_SRC, "../../host/src");

/** Names of the retired mapping plane — no module may define or call them again. */
const RETIRED_MAPPING =
  /\b(?:scopeDeliverable\w*|unscopeDeliverable\w*|toLogicalDeliverablePath|resolveChatScoped\w*|migrateLegacyChatDeliverables|prepareSessionChatDeliverables|physicalArtifactsRoot|physicalSkillOutputRoot|ensureChatDeliverableDirs)\b/;

/** Building a `chats/` path segment by hand (a string or template literal). */
const CHATS_SEGMENT = /^chats(?:\/|$)/;

/** Files that may spell the segment, with the reason. */
const CHATS_SEGMENT_OWNERS = new Map<string, string>([
  ["runtime/src/workspace/chat-session-layout.ts", "the layout owner"],
  [
    "runtime/src/sessions/project-deletion.ts",
    "deletes a session folder after realpath validation"
  ],
  [
    "runtime/src/tools/definitions/chat-project-tools.display.ts",
    "names the `chats` key of the list_project_chats result, not a path"
  ]
]);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === "whiteboard-editor") continue;
      sourceFiles(full, out);
    } else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function parseFile(file: string): ts.SourceFile {
  return parseSource(readFileSync(file, "utf8"), file);
}

/** Identifiers of the retired mapping plane used or declared in code (doc comments may name them). */
function retiredMappingNames(sf: ts.SourceFile): string[] {
  return allNodes(sf)
    .filter(
      (node): node is ts.Identifier => ts.isIdentifier(node) && RETIRED_MAPPING.test(node.text)
    )
    .map((node) => node.text);
}

/** Literals that begin a `chats/` path segment. */
function spellsChatsSegment(sf: ts.SourceFile): boolean {
  return stringLiterals(sf).some(({ text }) => CHATS_SEGMENT.test(text));
}

/** The file name of the chat's record of what it kept in the project library. */
function namesKeptRecord(sf: ts.SourceFile): boolean {
  return stringLiterals(sf).some(({ text }) => /\bkept\.json\b/.test(text));
}

function packageRelative(file: string): string {
  return path.relative(path.resolve(RUNTIME_SRC, "../.."), file).split(path.sep).join("/");
}

describe("chat session layout inventory", () => {
  const files = [...sourceFiles(RUNTIME_SRC), ...sourceFiles(CLI_SRC)];

  it("has no logical → physical chat path mapping", () => {
    const offenders = files.filter((file) => retiredMappingNames(parseFile(file)).length > 0);
    expect(offenders.map(packageRelative)).toEqual([]);
  });

  it("tells the retired names and a hand-built chats/ path from prose", () => {
    const parse = (text: string): ts.SourceFile => parseSource(text, "probe.ts");
    expect(retiredMappingNames(parse("const p = scopeDeliverablePath(x);"))).toEqual([
      "scopeDeliverablePath"
    ]);
    expect(retiredMappingNames(parse("// scopeDeliverablePath was removed"))).toEqual([]);
    expect(spellsChatsSegment(parse('const p = root + "chats/abc";'))).toBe(true);
    expect(spellsChatsSegment(parse("const p = `chats/${id}`;"))).toBe(true);
    expect(spellsChatsSegment(parse('const p = "recent chats";'))).toBe(false);
    expect(spellsChatsSegment(parse("// join(root, 'chats/x')"))).toBe(false);
  });

  it("spells the chats/ segment only in the layout owner", () => {
    const offenders = files
      .map(packageRelative)
      .filter((rel) => !CHATS_SEGMENT_OWNERS.has(rel))
      .filter((rel) => spellsChatsSegment(parseFile(path.resolve(RUNTIME_SRC, "../..", rel))));
    expect(offenders).toEqual([]);
  });

  it("names the kept record's file only in the layout owner (chat-kept.ts reads it through chatKeptRecordPath)", () => {
    const offenders = files
      .map(packageRelative)
      .filter((rel) => rel !== "runtime/src/workspace/chat-session-layout.ts")
      .filter((rel) => namesKeptRecord(parseFile(path.resolve(RUNTIME_SRC, "../..", rel))));
    expect(offenders).toEqual([]);
    expect(namesKeptRecord(parseSource('const f = ".mokun/kept.json";', "probe.ts"))).toBe(true);
    expect(namesKeptRecord(parseSource("// kept.json", "probe.ts"))).toBe(false);
  });
});
