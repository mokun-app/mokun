/**
 * Every RecoveryModeKind has a reachable clear path that matches its exit
 * condition. A mode that cannot resolve silences every other recovery of the
 * submit (`active_contract_stands`) — `greenfield_bootstrap` did exactly that
 * after a legal hand-written scaffold. The Record type makes a new kind a
 * compile error here until its exit path is declared AND proven; the variant
 * table + source scan below extend that to every builder VARIANT: each
 * (kind, requiredNextAction) pair a mode literal can produce must map to a
 * proven clear path.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  allNodes,
  calls,
  parseSource,
  propertyKeyName,
  stringLiterals
} from "../../../../../scripts/release/source-ast.mjs";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { buildArtifactWriteRecoveryMode } from "../artifact-write-recovery.js";
import { buildVerifyThrashRecoveryMode } from "../behavioral-bug-policy.js";
import { RECOVERY_MODE_CLASSIFICATION } from "../harness-strictness.js";
import {
  buildDiscoveryCraftRecoveryMode,
  requiresHighRungDiscovery
} from "./discovery-craft-policy.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import { defaultTaskHarnessContext } from "../greenfield-task-detection.js";
import {
  buildCutAnswerRecoveryMode,
  buildRepetitionRetryRecoveryMode
} from "./recovery-mode-builders.js";
import {
  buildBackgroundWaitRecoveryMode,
  buildChatContinuationRecoveryMode,
  buildDeliverableFidelityRecoveryMode,
  buildExploreRecoveryMode,
  buildFailureRecoveryMode,
  buildGreenfieldBootstrapRecoveryMode,
  buildModifiedReadRecoveryMode,
  buildOpenWorkRecoveryMode,
  buildPrecisionEditRecoveryMode,
  buildProviderRetryRecoveryMode,
  buildStreamRetryRecoveryMode,
  buildTextOnlyPlanRecoveryMode,
  buildToolCycleRecoveryMode,
  buildTransportRetryRecoveryMode,
  buildVerificationBlockedRecoveryMode,
  buildWriteRecoveryMode,
  familyOfNextAction,
  isTransientRecoveryMode,
  shouldClearRecoveryOnSuccessfulWrite,
  type RecoveryModeKind,
  type RecoveryModeState
} from "./recovery-mode.js";
import { buildPendingBackgroundWorkRecoveryMode } from "./recovery-mode-background-wait.js";
import {
  browseStallWriteMode,
  buildMatchMissStreakRecoveryMode,
  buildNoMutateToolCycleRecoveryMode
} from "./recovery-mode-builders.js";
import { NEXT_ACTION_IMPERATIVES } from "./recovery-mode.js";
import { isRecoveryMoveMade, type ExecutedMove } from "./recovery-mode-exit.js";
import { buildStreamWritePathRecoveryMode } from "./stream-write-path-policy.js";
import { buildWriteCompletionRecoveryMode } from "./write-completion-recovery.js";
import { makeTempDir } from "@mokun/core/test-support";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));

function tool(name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id: `${name}-1`, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

type ExitPath =
  /** `collectAndAnnounceWrites` → `shouldClearRecoveryOnSuccessfulWrite`. */
  | { path: "successful_write" }
  /** `stream-turn.ts` clears transient kinds on the next well-formed turn. */
  | { path: "well_formed_turn" }
  /** `LoopTurnContext` resolves an evidence-gated mode once its evidence is gone. */
  | { path: "exit_evidence"; retireEvidence: (ctx: LoopTurnContext) => void }
  /**
   * `recovery-mode-exit.ts` resolves the mode when the batch made its move;
   * `notAMove` is an executed call that must NOT resolve it (the cycle itself,
   * a failed retry).
   */
  | { path: "exit_move"; move: ProviderToolCall; notAMove?: ExecutedMove }
  /** The required move IS the final answer, which completes the submit. */
  | { path: "terminal_answer" }
  /** A dedicated evidence handler clears it: `owner` names the kind and clears. */
  | { path: "dedicated_clear"; owner: string }
  /** A completion contract: the finalize gate that minted it passes, the submit completes. */
  | { path: "completion_gate"; owner: string };

const DISCOVERY_REGISTRY = ["workspace_search_structural", "search_project_knowledge"];

const EXITS: Record<RecoveryModeKind, { sample: () => RecoveryModeState; exit: ExitPath }> = {
  explore_exhausted: {
    sample: () => buildExploreRecoveryMode(5, "change"),
    exit: { path: "successful_write" }
  },
  discovery_craft: {
    sample: () => buildDiscoveryCraftRecoveryMode("src/app.ts", DISCOVERY_REGISTRY),
    exit: { path: "dedicated_clear", owner: "discovery-auto-locate.ts" }
  },
  modified_read: {
    sample: () => buildModifiedReadRecoveryMode(["src/a.ts"], "replace"),
    exit: { path: "successful_write" }
  },
  tool_cycle: {
    sample: () => buildToolCycleRecoveryMode("cycle", ["workspace_read"], false),
    exit: { path: "successful_write" }
  },
  stream_retry: {
    sample: () => buildStreamRetryRecoveryMode("bad json"),
    exit: { path: "well_formed_turn" }
  },
  chat_continuation: {
    sample: () => buildChatContinuationRecoveryMode(),
    exit: { path: "terminal_answer" }
  },
  precision_edit: {
    sample: () => buildPrecisionEditRecoveryMode("src/a.ts", "replace"),
    exit: { path: "successful_write" }
  },
  write_recovery: {
    sample: () => buildWriteRecoveryMode("src/a.ts"),
    exit: { path: "successful_write" }
  },
  text_only_plan: {
    sample: () =>
      buildTextOnlyPlanRecoveryMode("narrated a search", { suggestedTools: ["web_search"] }),
    exit: { path: "exit_move", move: tool("web_search", { query: "x" }) }
  },
  failure_recovery: {
    sample: () => buildFailureRecoveryMode("three failures"),
    exit: {
      path: "exit_move",
      move: tool("workspace_read", { path: "src/a.ts" }),
      notAMove: {
        call: tool("workspace_read", { path: "src/a.ts" }),
        content: "Failed: file not found"
      }
    }
  },
  provider_retry: {
    sample: () => buildProviderRetryRecoveryMode("rejected"),
    exit: { path: "well_formed_turn" }
  },
  transport_retry: {
    sample: () => buildTransportRetryRecoveryMode("dropped"),
    exit: { path: "well_formed_turn" }
  },
  open_work: {
    sample: () => buildOpenWorkRecoveryMode(["finish feature"]),
    exit: { path: "completion_gate", owner: "phases/finalize-turn-open-work.ts" }
  },
  deliverable_fidelity: {
    sample: () => buildDeliverableFidelityRecoveryMode(["report.docx"]),
    exit: { path: "completion_gate", owner: "phases/finalize-turn-qa-gate.ts" }
  },
  verification_blocked: {
    sample: () => buildVerificationBlockedRecoveryMode("typecheck failed"),
    exit: { path: "dedicated_clear", owner: "tool-call-post-effects-signals.ts" }
  },
  verify_thrash: {
    sample: () => buildVerifyThrashRecoveryMode({ htmlPath: "index.html" }),
    exit: { path: "successful_write" }
  },
  greenfield_bootstrap: {
    sample: () => buildGreenfieldBootstrapRecoveryMode(),
    exit: {
      path: "exit_evidence",
      // Any legal scaffold path: catalog tool, or hand-written manifests + install.
      retireEvidence: (ctx) => {
        ctx.scaffold.markEstablished();
      }
    }
  },
  background_wait: {
    sample: () => buildBackgroundWaitRecoveryMode([{ id: "task-1" }]),
    exit: {
      path: "exit_move",
      move: tool("shell_task", { action: "wait", task_id: "task-1" })
    }
  }
};

const CYCLE_CALL = tool("workspace_read", { path: "src/a.ts" });

/**
 * Builder variants beyond the one sample per kind above. The source scan below
 * fails when a mode literal produces a (kind, requiredNextAction) pair that
 * neither table proves.
 */
const VARIANTS: Array<{ name: string; sample: () => RecoveryModeState; exit: ExitPath }> = [
  {
    name: "explore_exhausted investigate (answer)",
    sample: () => buildExploreRecoveryMode(5, "investigate"),
    exit: { path: "terminal_answer" }
  },
  {
    name: "explore_exhausted bug report (test a hypothesis)",
    sample: () => buildExploreRecoveryMode(12, "change", "bug_report"),
    exit: {
      path: "exit_move",
      move: tool("shell_exec", { command: "npm test -- src/parser.test.ts" }),
      notAMove: { call: tool("workspace_read", { path: "src/parser.ts" }), content: "ok" }
    }
  },
  {
    name: "tool_cycle identical call (switch_tool_or_strategy)",
    sample: () =>
      buildToolCycleRecoveryMode("cycle", ["workspace_read"], true, [
        `workspace_read${JSON.stringify({ path: "src/a.ts" })}`
      ]),
    exit: {
      path: "exit_move",
      move: tool("workspace_read", { path: "src/b.ts" }),
      notAMove: { call: CYCLE_CALL, content: "ok" }
    }
  },
  {
    name: "tool_cycle reasoning pattern (switch_tool_or_strategy, bare names)",
    sample: () => buildToolCycleRecoveryMode("cycle", ["workspace_read"], true),
    exit: {
      path: "exit_move",
      move: tool("workspace_search", { query: "handler" }),
      notAMove: { call: tool("workspace_read", { path: "src/other.ts" }), content: "ok" }
    }
  },
  {
    name: "text_only_plan answer revision (unsupported figures)",
    sample: () =>
      buildTextOnlyPlanRecoveryMode("figures no tool returned", {
        suggestedTools: ["run_analysis"],
        answerRevision: { shownToUser: true }
      }),
    exit: { path: "terminal_answer" }
  },
  {
    name: "tool_cycle no-mutate (answer)",
    sample: () => buildNoMutateToolCycleRecoveryMode("cycle", ["web_fetch"]),
    exit: { path: "terminal_answer" }
  },
  {
    name: "browse stall write voice",
    sample: () =>
      browseStallWriteMode(buildDiscoveryCraftRecoveryMode("src/app.ts", DISCOVERY_REGISTRY)),
    exit: { path: "successful_write" }
  },
  {
    name: "precision_edit match-miss suggested bytes",
    sample: () => buildMatchMissStreakRecoveryMode("src/a.ts", { hasSuggestedOldString: true }),
    exit: { path: "successful_write" }
  },
  {
    name: "precision_edit match-miss symbol edit",
    sample: () => buildMatchMissStreakRecoveryMode("src/a.ts"),
    exit: { path: "successful_write" }
  },
  {
    name: "precision_edit match-miss in-place rewrite",
    sample: () => buildMatchMissStreakRecoveryMode("page.html"),
    exit: { path: "successful_write" }
  },
  {
    name: "write_recovery chunked new-file write",
    sample: () =>
      buildWriteCompletionRecoveryMode({
        kind: "chunked_create_append",
        path: "src/a.ts"
      }),
    exit: { path: "successful_write" }
  },
  {
    name: "write_recovery artifact",
    sample: () => buildArtifactWriteRecoveryMode(),
    exit: { path: "successful_write" }
  },
  {
    name: "stream_retry chat continuation (answer allowed)",
    sample: () => buildStreamRetryRecoveryMode("Your response was empty.", { answerAllowed: true }),
    exit: { path: "well_formed_turn" }
  },
  {
    name: "stream_retry repetition cut",
    sample: () => buildRepetitionRetryRecoveryMode({ answerAllowed: false }),
    exit: { path: "well_formed_turn" }
  },
  {
    name: "stream_retry cut answer continuation",
    sample: () => buildCutAnswerRecoveryMode({ toolCallAllowed: true }),
    exit: { path: "well_formed_turn" }
  },
  {
    name: "stream_retry write path abort",
    sample: () => buildStreamWritePathRecoveryMode(),
    exit: { path: "well_formed_turn" }
  },
  {
    name: "verify_thrash ladder satisfied (finish)",
    sample: () => buildVerifyThrashRecoveryMode({ ladderSatisfied: true }),
    exit: { path: "terminal_answer" }
  },
  {
    name: "background_wait pending work",
    sample: () => buildPendingBackgroundWorkRecoveryMode([{ id: "task-1" }]),
    exit: {
      path: "exit_move",
      move: tool("shell_task", { action: "read", task_id: "task-1" })
    }
  }
];

function greenfieldCtx(): LoopTurnContext {
  const ctx = new LoopTurnContext({
    taskHarness: {
      ...defaultTaskHarnessContext(),
      occupancy: "empty",
      servingClass: "local_fragile"
    }
  });
  ctx.scaffold.seed({ stackBootstrapped: false, scaffoldEstablished: false, greenfieldMode: true });
  return ctx;
}

function ownerSource(owner: string): ts.SourceFile {
  const file = path.join(THIS_DIR, owner);
  return parseSource(readFileSync(file, "utf8"), file);
}

function mentionsIdentifier(sf: ts.SourceFile, name: string): boolean {
  return allNodes(sf).some((node) => ts.isIdentifier(node) && node.text === name);
}

/** The owner names the kind as a string literal in code (a comparison or a case), not in prose. */
function namesKind(sf: ts.SourceFile, kind: string): boolean {
  return stringLiterals(sf).some((literal) => literal.text === kind);
}

function proveExit(mode: RecoveryModeState, exit: ExitPath): void {
  switch (exit.path) {
    case "successful_write":
      expect(shouldClearRecoveryOnSuccessfulWrite(mode)).toBe(true);
      break;
    case "well_formed_turn":
      expect(isTransientRecoveryMode(mode.kind)).toBe(true);
      break;
    case "exit_evidence": {
      expect(RECOVERY_MODE_CLASSIFICATION[mode.kind].strictnessClass).toBe("evidence_gated");
      const ctx = greenfieldCtx();
      expect(ctx.armRecoveryMode(mode).outcome).toBe("armed");
      exit.retireEvidence(ctx);
      expect(ctx.activeRecoveryMode).toBeNull();
      break;
    }
    case "exit_move":
      expect(isRecoveryMoveMade(mode, [{ call: exit.move, content: "ok" }])).toBe(true);
      // A refused move never reached its tool and resolves nothing.
      expect(
        isRecoveryMoveMade(mode, [
          { call: exit.move, content: "[BLOCKED: refused] no", harnessRefusal: true }
        ])
      ).toBe(false);
      if (exit.notAMove) expect(isRecoveryMoveMade(mode, [exit.notAMove])).toBe(false);
      break;
    case "terminal_answer":
      expect(familyOfNextAction(mode.requiredNextAction)).toBe("done");
      break;
    case "dedicated_clear": {
      const owner = ownerSource(exit.owner);
      expect(calls(owner, "clearRecoveryMode").length).toBeGreaterThan(0);
      if (mode.kind === "discovery_craft") {
        expect(requiresHighRungDiscovery(mode)).toBe(true);
        expect(mentionsIdentifier(owner, "requiresHighRungDiscovery")).toBe(true);
      } else {
        expect(namesKind(owner, mode.kind)).toBe(true);
      }
      break;
    }
    case "completion_gate": {
      // Deliberately NOT cleared by a write — a write cannot prove completion.
      expect(shouldClearRecoveryOnSuccessfulWrite(mode)).toBe(false);
      expect(namesKind(ownerSource(exit.owner), mode.kind)).toBe(true);
      break;
    }
  }
}

describe("every RecoveryMode kind has a reachable exit that matches its exit condition", () => {
  it.each(Object.entries(EXITS))("%s", (kind, { sample, exit }) => {
    const mode = sample();
    expect(mode.kind).toBe(kind);
    proveExit(mode, exit);
  });
});

describe("every builder variant's requiredNextAction has a reachable exit", () => {
  it.each(VARIANTS.map((v) => [v.name, v] as const))("%s", (_name, { sample, exit }) => {
    proveExit(sample(), exit);
  });

  it("covers every (kind, requiredNextAction) pair a mode literal can produce", () => {
    const covered = new Set(
      [...Object.values(EXITS), ...VARIANTS].map(({ sample }) => {
        const mode = sample();
        return `${mode.kind}/${mode.requiredNextAction}`;
      })
    );
    const produced = scanModeLiteralPairs(path.resolve(THIS_DIR, ".."));
    expect(produced.size).toBeGreaterThan(20);
    const missing = [...produced].filter((pair) => {
      const [kind, action] = pair.split("/");
      if (kind !== "*") return !covered.has(pair);
      return ![...covered].some((c) => c.endsWith(`/${action}`));
    });
    expect(missing).toEqual([]);
  });
});

const ACTIONS = new Set(Object.keys(NEXT_ACTION_IMPERATIVES));
const KINDS = new Set(Object.keys(RECOVERY_MODE_CLASSIFICATION));

/**
 * `kind/action` pairs of every RecoveryMode object literal under `agent/`
 * (ternaries yield one pair per branch). A `kind: base.kind` literal yields
 * `* /action`: any proven kind with that action covers it.
 */
function modeLiteralPairs(sf: ts.SourceFile): Set<string> {
  const pairs = new Set<string>();
  for (const node of allNodes(sf)) {
    if (!ts.isObjectLiteralExpression(node)) continue;
    const own = (name: string): ts.Expression | undefined =>
      node.properties.find(
        (property): property is ts.PropertyAssignment =>
          ts.isPropertyAssignment(property) && propertyKeyName(property.name) === name
      )?.initializer;
    const action = own("requiredNextAction");
    const kindValue = own("kind");
    if (!action || !kindValue) continue;
    const kind = ts.isStringLiteralLike(kindValue)
      ? kindValue.text
      : ts.isPropertyAccessExpression(kindValue) && kindValue.name.text === "kind"
        ? "*"
        : undefined;
    if (kind === undefined || (kind !== "*" && !KINDS.has(kind))) continue;
    const collect = (inner: ts.Node): void => {
      if (ts.isStringLiteralLike(inner) && ACTIONS.has(inner.text))
        pairs.add(`${kind}/${inner.text}`);
      ts.forEachChild(inner, collect);
    };
    collect(action);
  }
  return pairs;
}

function scanModeLiteralPairs(root: string): Set<string> {
  const pairs = new Set<string>();
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
      const source = readFileSync(abs, "utf8");
      if (!source.includes("requiredNextAction")) continue;
      for (const pair of modeLiteralPairs(parseSource(source, abs))) pairs.add(pair);
    }
  };
  walk(root);
  return pairs;
}

describe("the mode-literal scan reads syntax", () => {
  const parse = (text: string): ts.SourceFile => parseSource(text, "probe.ts");

  it("pairs a literal's kind with every branch of its requiredNextAction", () => {
    const [kind] = [...KINDS];
    const [first, second] = [...ACTIONS];
    const pairs = modeLiteralPairs(
      parse(
        [
          `const a = { kind: "${kind}", requiredNextAction: whole ? "${first}" : "${second}" };`,
          `const b = { kind: base.kind, requiredNextAction: "${first}" };`,
          `// { kind: "${kind}", requiredNextAction: "${second}" }`,
          `const c = { kind: "unknown_kind", requiredNextAction: "${second}" };`
        ].join("\n")
      )
    );
    expect([...pairs].sort()).toEqual(
      [`${kind}/${first}`, `${kind}/${second}`, `*/${first}`].sort()
    );
  });

  it("finds a kind in code and not in a comment", () => {
    expect(
      namesKind(parse('if (mode.kind === "failure") clearRecoveryMode(ctx);'), "failure")
    ).toBe(true);
    expect(namesKind(parse('// "failure" clears here'), "failure")).toBe(false);
  });
});

describe("greenfield_bootstrap resolves on a hand-written scaffold (P1-1)", () => {
  it("frees the contract slot once the scaffold is established by a toolchain install", async () => {
    const { applyToolchainInstallSignals } = await import("./tool-call-post-effects-signals.js");
    const { writeFile, rm } = await import("node:fs/promises");
    const workspaceRoot = await makeTempDir("mokun-gf-exit-");
    try {
      await writeFile(path.join(workspaceRoot, "package.json"), '{"name":"x","version":"1.0.0"}');
      const ctx = greenfieldCtx();
      expect(ctx.armRecoveryMode(buildGreenfieldBootstrapRecoveryMode()).outcome).toBe("armed");
      await applyToolchainInstallSignals({
        regularCalls: [tool("shell_exec", { command: "npm install" })],
        results: [
          {
            id: "1",
            name: "shell_exec",
            content: "exit code: 0\nadded 1 package",
            programResult: true
          }
        ],
        loopCtx: ctx,
        workspaceRoot,
        sink: {}
      } as never);
      expect(ctx.scaffold.scaffoldEstablished).toBe(true);
      expect(ctx.activeRecoveryMode).toBeNull();
      // Other recoveries can arm again.
      expect(ctx.armRecoveryMode(buildFailureRecoveryMode("f")).outcome).toBe("armed");
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("a write alone (manifest without install) does not resolve it", () => {
    const ctx = greenfieldCtx();
    ctx.armRecoveryMode(buildGreenfieldBootstrapRecoveryMode());
    expect(shouldClearRecoveryOnSuccessfulWrite(ctx.activeRecoveryMode)).toBe(false);
    expect(ctx.activeRecoveryMode?.kind).toBe("greenfield_bootstrap");
  });
});
