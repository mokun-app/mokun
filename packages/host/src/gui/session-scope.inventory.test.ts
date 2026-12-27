/**
 * Ratchet (Parallel Sessions P6.1): modules that build or run ONE
 * conversation's closures must read that conversation's `SessionScope`, never
 * the focused-session views on `ctx` — with several chats live, `ctx.store`
 * is whichever chat the user looks at, not the one the closure belongs to.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseSource, propertyAccesses } from "../../../../scripts/release/source-ast.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The per-scope modules the runtime owns: the same rule holds where their host stands in for `ctx`. */
const RUNTIME_SESSION = "../../../runtime/src/agent/session";
const RUNTIME_CONTROLLER = "../../../runtime/src/agent/controller";

const PER_SCOPE_MODULES = [
  "session-scope.ts",
  "session-scope-seed.ts",
  "session-crash-marker.ts",
  "session-host.ts",
  "session-persist.ts",
  "session-pins-wiring.ts",
  "session-worktree-wiring.ts",
  "wire-builtin-tool-executor.ts",
  "session-grants.ts",
  "latest-user-turn.ts",
  "wire-agent-controller.ts",
  "attachment-wiring.ts",
  "session-messaging-wiring.ts",
  `${RUNTIME_SESSION}/project-context.ts`,
  `${RUNTIME_CONTROLLER}/session-persist.ts`,
  `${RUNTIME_CONTROLLER}/session-serving.ts`
];

const FOCUSED_VIEWS = new Set([
  "sessionId",
  "store",
  "agentController",
  "chatWorkingFolder",
  "sessionChatPins",
  "sessionWorkspaceOverride",
  "checkpointManager",
  "codeRepairSession"
]);

/** Names read from `ctx` (`ctx.name`) in the module, with the line of each read. */
function ctxReads(file: string): Array<{ name: string; line: number }> {
  return propertyAccesses(parseSource(readFileSync(path.join(HERE, file), "utf8"), file), "ctx");
}

describe("session scope ratchet", () => {
  it.each(PER_SCOPE_MODULES)("%s reads its scope, not ctx's focused-session views", (file) => {
    const reads = ctxReads(file).filter((read) => FOCUSED_VIEWS.has(read.name));
    expect(reads.map((read) => `${file}:${read.line} ctx.${read.name}`)).toEqual([]);
  });
});

/**
 * Ratchet (R8, one chat runtime for several projects): a conversation's
 * project is its scope's (`chatProjectRootFor` / `projectOf`), never the
 * process root. `ctx.workspaceRoot` in a per-scope module is either the
 * owner's fallback or a deliberately process-level read — each one counted here.
 */
const PROCESS_ROOT_READS: Record<string, number> = {
  // Owners: the scope → project resolution and its process-root fallback (project-context.ts
  // also knows the shared space a client may name).
  "session-worktree-wiring.ts": 6,
  [`${RUNTIME_SESSION}/project-context.ts`]: 5,
  // The user's terminal panel runs in the process root.
  "wire-builtin-tool-executor.ts": 1,
  // Shared services wired once per process (sandbox readiness at boot).
  "wire-agent-controller.ts": 1,
  // Code-mode attachment layout (chat resolves the session's project).
  "attachment-wiring.ts": 1,
  // A legacy record without a stored root ran in the process root; the cli side hands the root over.
  [`${RUNTIME_CONTROLLER}/session-persist.ts`]: 1,
  "session-persist.ts": 1
};

/** Process-wide chat state retired by R8 — a project's lives on its `ProjectContext`. */
const RETIRED_PROCESS_PROJECT_FIELDS = new Set([
  "chatWorkspaceContext",
  "chatReadOnlyRoots",
  "chatKnowledgeSources",
  "memoryWorkspaceHashes",
  "memoryWorkspaceLabels",
  "memoryFeatureEnabled"
]);

describe("project scope ratchet", () => {
  it.each(PER_SCOPE_MODULES)("%s reads the process root only where counted", (file) => {
    const reads = ctxReads(file).filter((read) => read.name === "workspaceRoot");
    expect(reads.length).toBe(PROCESS_ROOT_READS[file] ?? 0);
  });

  it("no gui module reads a retired process-wide project field", () => {
    const offenders = readdirSync(HERE)
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .filter((file) =>
        ctxReads(file).some((read) => RETIRED_PROCESS_PROJECT_FIELDS.has(read.name))
      );
    expect(offenders).toEqual([]);
  });
});

/**
 * A client action reaches "the focused chat" through the cell of the view that made it
 * (`focus-cell.ts`): read or moved on `ctx`, it would be the window's for every view.
 */
const WINDOW_FOCUS = new Set([
  ...FOCUSED_VIEWS,
  "doSwitchSession",
  "doCreateSession",
  "doForkSession",
  "doOpenChatProject"
]);

describe("view focus ratchet", () => {
  const actionDeps = readdirSync(HERE).filter(
    (file) => /^ipc-deps-.*\.ts$/.test(file) && !file.endsWith(".test.ts")
  );

  it.each(actionDeps)("%s neither reads nor moves the window's focus on ctx", (file) => {
    const reads = ctxReads(file).filter((read) => WINDOW_FOCUS.has(read.name));
    expect(reads.map((read) => `${file}:${read.line} ctx.${read.name}`)).toEqual([]);
  });
});
