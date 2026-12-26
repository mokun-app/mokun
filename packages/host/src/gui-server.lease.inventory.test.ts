import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";
import { calls, parseSource } from "../../../scripts/release/source-ast.mjs";

/**
 * Whoever writes the runtime lease removes it on a hard kill, in every boot
 * mode: an inert (MOKUN_INERT=1) or headless host killed hard must not leave a
 * stale lease behind.
 */
function isLeaseDeleteHook(statement: ts.Statement): boolean {
  if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) {
    return false;
  }
  const { expression: callee, arguments: args } = statement.expression;
  const hook = args[0];
  return (
    ts.isIdentifier(callee) &&
    callee.text === "registerHardShutdownHook" &&
    hook !== undefined &&
    ts.isArrowFunction(hook) &&
    ts.isCallExpression(hook.body) &&
    ts.isIdentifier(hook.body.expression) &&
    hook.body.expression.text === "deleteLockfile"
  );
}

/** Lines of `writeLockfile(…)` statements with no unconditional lease-delete hook in the same block. */
function writesWithoutDeleteHook(sf: ts.SourceFile): number[] {
  return calls(sf, "writeLockfile")
    .filter(({ node }) => {
      const block = node.parent.parent;
      return !(ts.isBlock(block) && block.statements.some(isLeaseDeleteHook));
    })
    .map(({ line }) => line);
}

/** Lines of `deleteLockfile(…)` calls nested under an `if` that tests `inert` or `headless`. */
function bootModeGatedDeletes(sf: ts.SourceFile): number[] {
  return calls(sf, "deleteLockfile")
    .filter(({ node }) => {
      for (let at: ts.Node = node; at.parent; at = at.parent) {
        const parent = at.parent;
        if (ts.isIfStatement(parent) && parent.expression !== at) {
          let readsMode = false;
          const scan = (inner: ts.Node): void => {
            if (ts.isIdentifier(inner) && (inner.text === "inert" || inner.text === "headless")) {
              readsMode = true;
            }
            ts.forEachChild(inner, scan);
          };
          scan(parent.expression);
          if (readsMode) return true;
        }
      }
      return false;
    })
    .map(({ line }) => line);
}

describe("runtime lease cleanup", () => {
  const sf = parseSource(readFileSync(new URL("./gui-server.ts", import.meta.url), "utf8"));
  const leaseOwner = parseSource(
    readFileSync(new URL("./gui/boot-log.ts", import.meta.url), "utf8")
  );

  it("registers the hard-shutdown lease delete with every lease write", () => {
    expect(calls(leaseOwner, "writeLockfile").length).toBeGreaterThan(0);
    expect(calls(sf, "writeLockfile")).toEqual([]);
    expect(writesWithoutDeleteHook(leaseOwner)).toEqual([]);
  });

  it("does not gate the lease delete on the inert / headless boot mode", () => {
    expect(calls(sf, "deleteLockfile").length).toBeGreaterThan(0);
    expect(bootModeGatedDeletes(sf)).toEqual([]);
  });

  it("tells a gated or unhooked lease from an unconditional one", () => {
    const gated = parseSource(
      "function boot(inert: boolean) { if (!inert) { deleteLockfile(hash, mode); } }"
    );
    expect(bootModeGatedDeletes(gated)).toEqual([1]);
    const nested = parseSource(
      "function boot(mode: { headless: boolean }) { writeLockfile(h); if (!mode.headless) { registerHardShutdownHook(() => deleteLockfile(h)); } }"
    );
    expect(writesWithoutDeleteHook(nested)).toEqual([1]);
    expect(bootModeGatedDeletes(nested)).toEqual([1]);
    const open = parseSource(
      "function boot() { writeLockfile(h); registerHardShutdownHook(() => deleteLockfile(h)); }"
    );
    expect(writesWithoutDeleteHook(open)).toEqual([]);
    expect(bootModeGatedDeletes(open)).toEqual([]);
  });
});
