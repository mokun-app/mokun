import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";
import { calls, parseSource } from "../../../scripts/release/source-ast.mjs";

/**
 * The runtime's process-wide pools (shell tasks, change feeds, file-context
 * watchers, warm Chromium) have one disposer, and each host exit path must
 * await it: a host that returns instead of exiting would be held open by a
 * live watcher.
 */
const HOST_EXIT_PATHS = ["./gui-server.ts", "./headless-exec.ts"];

const POOL_DISPOSERS = new Set([
  "killAllShellTasks",
  "stopAllWorkspaceChangeFeeds",
  "stopAllFileContextWatchers",
  "stopFileContextWatchers",
  "disposeAllWarmBrowsers"
]);

/** True when `node` sits inside an `await` expression (through promise combinators and parens). */
function isAwaited(node: ts.Node): boolean {
  for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
    if (ts.isAwaitExpression(at)) return true;
    if (ts.isBlock(at) || ts.isSourceFile(at) || ts.isFunctionLike(at)) return false;
  }
  return false;
}

function disposeCalls(source: string): ts.CallExpression[] {
  return calls(parseSource(source), "disposeRuntimeProcessResources").map(({ node }) => node);
}

function directPoolDisposals(source: string): string[] {
  return calls(parseSource(source))
    .filter((call) => call.name !== undefined && POOL_DISPOSERS.has(call.name))
    .map((call) => call.name!);
}

describe("host exit paths dispose runtime process resources", () => {
  it.each(HOST_EXIT_PATHS)("%s awaits disposeRuntimeProcessResources", (file) => {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    const disposals = disposeCalls(source);
    expect(disposals.length).toBeGreaterThan(0);
    expect(disposals.some(isAwaited)).toBe(true);
  });

  it.each(HOST_EXIT_PATHS)("%s does not dispose a pool on its own beside it", (file) => {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    expect(directPoolDisposals(source)).toEqual([]);
  });

  it("tells an awaited disposer and a direct pool teardown from look-alikes", () => {
    const awaited =
      "async function exit() { await Promise.all([disposeRuntimeProcessResources(), x()]); }";
    const dropped = "function exit() { disposeRuntimeProcessResources(); }";
    expect(disposeCalls(awaited).some(isAwaited)).toBe(true);
    expect(disposeCalls(dropped).some(isAwaited)).toBe(false);
    expect(directPoolDisposals("killAllShellTasks(); host.disposeAllWarmBrowsers();")).toEqual([
      "killAllShellTasks",
      "disposeAllWarmBrowsers"
    ]);
    expect(
      directPoolDisposals("killAllShellTasksForWorkspace(root); // killAllShellTasks()")
    ).toEqual([]);
  });
});
