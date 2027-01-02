/**
 * Ratchet: `IPC_SESSION_SCOPED_METHODS` names every method that acts on one
 * conversation, and the clients read the same list from the contract file.
 * A processor case that reads conversation-bound deps without being listed
 * would let a client send it without the envelope `sessionId` — and a focus
 * change racing the request would route it into another chat.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  allNodes,
  parseSource,
  propertyAccesses
} from "../../../../scripts/release/source-ast.mjs";
import { IPC_SESSION_SCOPED_METHODS } from "./protocol.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "../../../..");
const SESSION_BOUND_DEPS = new Set([
  "store",
  "agentController",
  "checkpointManager",
  "getWorkingFolder",
  "setChatWorkingFolder",
  "getSessionChatPins",
  "patchSessionPins"
]);
/**
 * Methods addressed by an explicit id param: they read the focused chat only
 * as a default for it, or match it against that id (`peekSession` reads a live
 * chat's own store).
 */
const ID_PARAM_METHODS = new Set(["loadSession", "exportSession", "peekSession"]);

/**
 * Methods (`case "name":`) whose body reads a conversation-bound `deps.*`.
 * Grouped cases (`case "a": case "b": {…}`) share the next non-empty body.
 */
function sessionBoundMethods(sf: ts.SourceFile): string[] {
  const reads = propertyAccesses(sf, "deps").filter(({ name }) => SESSION_BOUND_DEPS.has(name));
  const methods: string[] = [];
  for (const block of allNodes(sf).filter(ts.isCaseBlock)) {
    const clauses = block.clauses;
    clauses.forEach((clause, index) => {
      if (!ts.isCaseClause(clause) || !ts.isStringLiteralLike(clause.expression)) return;
      let owner = index;
      while (clauses[owner]!.statements.length === 0 && owner + 1 < clauses.length) owner += 1;
      const body = clauses[owner]!;
      if (reads.some(({ node }) => node.pos >= body.pos && node.end <= body.end)) {
        methods.push(clause.expression.text);
      }
    });
  }
  return methods;
}

describe("session-scoped IPC methods", () => {
  it("finds conversation-bound cases through grouped cases, ignoring comments", () => {
    const sf = parseSource(
      [
        "function run(method: string, deps: Deps) {",
        "  switch (method) {",
        '    case "alpha":',
        '    case "beta": {',
        "      return deps.store.get();",
        "    }",
        '    case "gamma":',
        "      // deps.agentController is only mentioned here",
        "      return deps.clock();",
        "  }",
        "}"
      ].join("\n"),
      "probe-processor.ts"
    );
    expect(sessionBoundMethods(sf)).toEqual(["alpha", "beta"]);
  });

  it("match the contract file every client asserts against", () => {
    const contract = JSON.parse(
      readFileSync(path.join(REPO_ROOT, "contracts/ipc-session-scoped-methods.json"), "utf8")
    ) as { methods: string[] };
    expect([...IPC_SESSION_SCOPED_METHODS].sort()).toEqual([...contract.methods].sort());
  });

  // The Swift test suites assert the same, but only an Xcode build runs those.
  it.each([
    "packages/swift-gui/Mokun/Services/MokunAPIService+Actions.swift",
    "packages/ios-gui/MokunCompanion/CompanionSessionScope.swift"
  ])("are the ones %s sends with a chat", (file) => {
    const source = readFileSync(path.join(REPO_ROOT, file), "utf8");
    const list = /sessionScopedMethods: Set<String> = \[([^\]]*)\]/u.exec(source)?.[1] ?? "";
    const names = [...list.matchAll(/^(?!\s*\/\/).*$/gmu)].flatMap(([line]) =>
      [...line.matchAll(/"(\w+)"/gu)].map((match) => match[1])
    );
    expect(names.sort()).toEqual([...IPC_SESSION_SCOPED_METHODS].sort());
  });

  it("list every processor case that reads conversation-bound deps", () => {
    const dir = path.join(HERE, "processors");
    const unlisted: string[] = [];
    for (const file of readdirSync(dir).filter((name) => name.endsWith("-processor.ts"))) {
      const full = path.join(dir, file);
      for (const method of sessionBoundMethods(parseSource(readFileSync(full, "utf8"), full))) {
        if (ID_PARAM_METHODS.has(method)) continue;
        if (!IPC_SESSION_SCOPED_METHODS.has(method as never)) unlisted.push(`${file}: ${method}`);
      }
    }
    expect(unlisted).toEqual([]);
  });
});
