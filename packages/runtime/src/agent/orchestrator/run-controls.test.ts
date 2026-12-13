import { describe, expect, it } from "vitest";

import {
  beginRunControls,
  expireServedOneShotRunControls,
  nextRunControlKey,
  retireRecoveryRunControl,
  setRunControl,
  setStructuredRunControl,
  withRunControls
} from "./run-controls.js";
import { selectRunControls } from "./run-controls-select.js";
import {
  enforceAutoKeyedRunControlCap,
  MAX_AUTO_KEYED_RUN_CONTROLS,
  MAX_TURNS_ALIVE_UNSERVED
} from "./run-control-pressure.js";
import type { RunControlEntry, RunControlState } from "./phases/types.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import type { LoopSubmitFacts } from "./loop-turn-submit-facts.js";
import { defaultTaskHarnessContext } from "../task-harness-types.js";
import { tabularReadRedirectResolutionPredicate } from "./tool-call-pre-guards-tabular-read.js";
import {
  ATTACHMENT_DERIVED_RESULT_CHECK_ID,
  attachmentAnalysisCheckArgsHash
} from "../attachment-evidence-policy.js";
import {
  buildExploreRecoveryMode,
  buildModifiedReadRecoveryMode,
  buildRecoveryModeMessage,
  buildStreamRetryRecoveryMode,
  buildVerificationBlockedRecoveryMode,
  buildWriteRecoveryMode
} from "./recovery-mode.js";
import { buildDiscoveryCraftRecoveryMode } from "./discovery-craft-policy.js";
import { clearHighRungRecoveryEpisode } from "./discovery-auto-locate.js";
import { EXPLORE_THINKING_DEMOTE_AFTER } from "./explore-budget-policy.js";
import {
  SYSTEM_REMINDER_CLOSE,
  SYSTEM_REMINDER_OPEN,
  controlCanaryMarker,
  isControlInjectionWrapped
} from "./control-injection.js";
import {
  routeHarnessMessage,
  steeringChannel,
  type HarnessMessageChannel
} from "./harness-message-channel.js";
import { formatAutoVerifyReport } from "../harness-auto-verify.js";
import { RunHandleState } from "./host-run-state.js";
import { SubmitInputState } from "./host-submit-input-state.js";

function runHandles(loopCtx: LoopTurnContext, canary: string): RunHandleState {
  const run = new RunHandleState();
  run.beginControls(canary);
  run.attachLoopCtx(loopCtx);
  return run;
}

type Host = Parameters<typeof setRunControl>[0] & { run: RunHandleState };

/** Model history the served controls are written into (`run-control-delivery.ts`). */
function controlHistory() {
  const messages: Array<{ role: string; content?: unknown }> = [];
  return {
    getHistory: () => messages,
    addMessage: (message: { role: string; content?: unknown }) => {
      messages.push(message);
    }
  };
}

const makeHost = (facts: Partial<LoopSubmitFacts> = {}): Host => {
  const host = {
    activeRunControls: new Map<string, RunControlEntry>(),
    run: runHandles(new LoopTurnContext(facts), "cx-test-canary"),
    controlDeliveries: new Map(),
    submitInput: new SubmitInputState(),
    history: controlHistory()
  } as unknown as Host;
  return host;
};

/** Unwrap control-audience tags so assertions stay about harness body text. */
function unwrapControlBody(content: string): string {
  let s = content.trim();
  if (s.startsWith(SYSTEM_REMINDER_OPEN) && s.endsWith(SYSTEM_REMINDER_CLOSE)) {
    s = s.slice(SYSTEM_REMINDER_OPEN.length, -SYSTEM_REMINDER_CLOSE.length).trim();
  }
  s = s.replace(/^<!--mokun-cx:[a-z0-9-]+-->\s*/i, "").trim();
  return s;
}

/** This turn's selected controls — what `withRunControls` writes when new. */
const served = (host: Host): string[] =>
  selectRunControls(host).map((c) => unwrapControlBody(String(c.message.content)));

const servedRaw = (host: Host): string[] =>
  selectRunControls(host).map((c) => String(c.message.content));

/**
 * Read the typed state, not the rendered sentence. Assertions on prose broke
 * ten tests in one refactor without a single behaviour change — the contract
 * is the state, the wording is a rendering detail.
 */
const stateOf = (host: Host, key: string): RunControlState | undefined =>
  host.activeRunControls.get(key)?.state;

function listAutoCount(host: Host): number {
  return [...host.activeRunControls.keys()].filter(
    (key) =>
      key.startsWith("post-effect:") ||
      key.startsWith("tool-guard:") ||
      key.startsWith("bootstrap:") ||
      key.startsWith("context:")
  ).length;
}

describe("run controls", () => {
  it("wraps control injections with system-reminder and the submit canary", () => {
    const host = makeHost();
    setRunControl(host, "context-budget", "[CONTEXT BUDGET — 66% of ~20,000 tokens] trim");
    const raw = servedRaw(host);
    expect(raw).toHaveLength(1);
    expect(isControlInjectionWrapped(raw[0]!)).toBe(true);
    expect(raw[0]).toContain(controlCanaryMarker("cx-test-canary"));
    expect(served(host)).toEqual(["[CONTEXT BUDGET — 66% of ~20,000 tokens] trim"]);
  });

  it("serves every active control at the tail, stable before volatile (4-10)", () => {
    const host = makeHost();
    setRunControl(host, "session-manifest", "## SESSION CONTEXT (harness)\nTurn 3");
    setRunControl(host, "contracts", "[PROJECT CONTRACTS] ok");
    setRunControl(host, "context-budget", "[CONTEXT BUDGET — 66% of ~20,000 tokens] trim");
    expect(served(host)).toEqual([
      "[PROJECT CONTRACTS] ok",
      "## SESSION CONTEXT (harness)\nTurn 3",
      "[CONTEXT BUDGET — 66% of ~20,000 tokens] trim"
    ]);
  });

  it("keeps history evidence non-imperative beside one dominant recovery voice", () => {
    const host = makeHost();
    setStructuredRunControl(host, "recovery-mode", {
      kind: "recovery-mode",
      mode: buildVerificationBlockedRecoveryMode("workspace_verify_project failed", {
        subjectPaths: ["src/app.ts"]
      })
    });
    const historyDelta = [
      formatAutoVerifyReport({
        milestone: "post_write",
        allPassed: false,
        message: "",
        results: [
          {
            check: "workspace_verify_project",
            success: false,
            summary: "typecheck failed",
            findings: []
          }
        ]
      })
    ];

    expect(historyDelta.join("\n")).not.toMatch(
      /(?:^|\n|[.!?]\s+)\s*(?:fix|call|run|use|continue|finish|do not|don't)\b/imu
    );
    const completeRequest = [...historyDelta, ...served(host)];
    expect(completeRequest.filter((block) => block.includes("[RECOVERY MODE:"))).toHaveLength(1);
    expect(completeRequest.filter((block) => /\[BLOCKED:|\[STEER\]/u.test(block))).toHaveLength(0);
  });

  it("skips a new auto-key whose text is already active", () => {
    const host = makeHost();
    setRunControl(host, nextRunControlKey(host, "post-effect"), "scaffold left an orphan");
    setRunControl(host, nextRunControlKey(host, "post-effect"), "scaffold left an orphan");

    // The duplicate must not become a second tail block: the whole map is
    // re-served every turn, so it would re-prefill for nothing.
    expect(served(host)).toEqual(["scaffold left an orphan"]);
  });

  it("collapses a restated command family across auto-keys, newest wins", () => {
    const host = makeHost();
    setRunControl(host, nextRunControlKey(host, "post-effect"), "[AUTO VERIFY — 2] ok");
    setRunControl(host, nextRunControlKey(host, "post-effect"), "[AUTO VERIFY — 5] changed");

    // `post-effect:N` mints a fresh key every call, so key equality can never
    // collapse these — the family does. Stacked verify blocks were re-prefilled
    // on every tool-loop turn and said nothing new.
    expect(served(host)).toEqual(["[AUTO VERIFY — 5] changed"]);
  });

  it("keeps distinct informational context payloads side by side", () => {
    const host = makeHost();
    setRunControl(host, nextRunControlKey(host, "post-effect"), "[PROJECT HOOK CONTEXT] lint hook");
    setRunControl(host, nextRunControlKey(host, "post-effect"), "[PROJECT HOOK CONTEXT] test hook");

    // Notes are context, not commands: collapsing them would lose information.
    expect(served(host)).toHaveLength(2);
  });

  it("still replaces in place when the same key is re-set", () => {
    const host = makeHost();
    setRunControl(host, "auto-verify", "first");
    setRunControl(host, "auto-verify", "second");
    expect(served(host)).toEqual(["second"]);
  });

  it("keeps the entry when an existing key is re-set to identical content", () => {
    const host = makeHost();
    setRunControl(host, "auto-verify", "check the build");
    const first = host.activeRunControls.get("auto-verify");
    withRunControls(host, []); // timesServed → 1
    expect(first?.timesServed).toBe(1);
    setRunControl(host, "auto-verify", "check the build");
    // Same entry object, not a churned copy — the served count survives.
    expect(host.activeRunControls.get("auto-verify")).toBe(first);
    expect(first?.timesServed).toBe(1);
    expect(served(host)).toEqual(["check the build"]);
  });

  it("replaces a resolved entry when its key is re-set to identical content", () => {
    const host = makeHost();
    setRunControl(host, "auto-verify", "check the build");
    const first = host.activeRunControls.get("auto-verify");
    if (first) first.resolved = true;
    setRunControl(host, "auto-verify", "check the build");
    const second = host.activeRunControls.get("auto-verify");
    expect(second).not.toBe(first);
    expect(second?.resolved).toBeUndefined();
    expect(served(host)).toEqual(["check the build"]);
  });

  it("replaces an expiring entry when it is re-set non-expiring with identical content", () => {
    const host = makeHost();
    setRunControl(host, "detour", "browse now", { ttlTurns: 1 });
    setRunControl(host, "detour", "browse now");
    expect(host.activeRunControls.get("detour")?.ttlTurns).toBeUndefined();
    expect(served(host)).toEqual(["browse now"]);
    expect(served(host)).toEqual(["browse now"]);
  });

  it("keeps a new isResolved predicate when the content is identical", () => {
    const host = makeHost();
    setRunControl(host, "auto-verify", "check the build");
    const isResolved = () => true;
    setRunControl(host, "auto-verify", "check the build", { isResolved });
    expect(host.activeRunControls.get("auto-verify")?.isResolved).toBe(isResolved);
  });

  it("renders structured recovery mode through a stable keyed control", () => {
    const host = makeHost();
    setStructuredRunControl(
      host,
      "recovery-mode",
      {
        kind: "recovery-mode",
        mode: {
          kind: "explore_exhausted",
          summary: "Only observe/verify turns happened.",
          requiredNextAction: "write_known_path",
          exitCondition: "a file is changed"
        }
      },
      { ttlTurns: 2 }
    );
    const state = stateOf(host, "recovery-mode");
    expect(state).toMatchObject({
      kind: "recovery-mode",
      mode: { kind: "explore_exhausted", requiredNextAction: "write_known_path" }
    });
    // One rendering check keeps the wire format honest; the contract above is
    // what the assertion is actually about.
    expect(served(host)[0]).toContain("[RECOVERY MODE: discovery_stall]");
  });

  it("renders advisory controls from the shared compact field set", () => {
    const host = makeHost();
    setStructuredRunControl(host, "auto-verify", {
      kind: "advisory",
      family: "verification_follow_up",
      summary: "Verification still found failures.",
      requiredNextAction: "fix the failing checks",
      allowedToolFamilies: ["repair edit", "targeted verification"],
      exitCondition: "the failing checks pass"
    });
    expect(served(host)[0]).toContain("Required next action: fix the failing checks.");
    // Tool families are not tool names; the model cannot map them to a call.
    expect(served(host)[0]).not.toContain("repair edit");
    expect(served(host)[0]).toContain("Exit condition");
    // No `Confidence:` — the field was "high" on all 18 builders, so it was
    // tail weight without information.
    expect(served(host)[0]).not.toContain("Confidence");
  });

  it("suppresses optimization nudges while productive recovery is underway", () => {
    const host = makeHost();
    host.run.attachLoopCtx(new LoopTurnContext());
    host.run.activeLoopCtx!.steering.noteProductiveTurn(true);
    setRunControl(
      host,
      "turn-efficiency",
      "[TURN EFFICIENCY: batch reads] Batch your reads together.",
      {
        oneShot: true,
        family: "optimization_nudge"
      }
    );
    expect(served(host)).toEqual([]);
  });

  it("drops lower-priority optimization when recovery is active", () => {
    const host = makeHost();
    setStructuredRunControl(host, "recovery-mode", {
      kind: "recovery-mode",
      mode: {
        kind: "explore_exhausted",
        summary: "Only observe/verify turns happened.",
        requiredNextAction: "write_known_path",
        exitCondition: "a file is changed"
      }
    });
    setRunControl(
      host,
      "turn-efficiency",
      "[TURN EFFICIENCY: batch reads] Batch your reads together.",
      {
        oneShot: true,
        family: "optimization_nudge"
      }
    );
    expect(served(host)).toHaveLength(1);
    expect(served(host)[0]).toContain("[RECOVERY MODE: discovery_stall]");
  });

  it("does not deduplicate expiring controls — re-setting them extends the TTL", () => {
    const host = makeHost();
    setRunControl(host, "detour", "browse now", { ttlTurns: 2 });
    withRunControls(host, []); // timesServed → 1
    setRunControl(host, "detour", "browse now", { ttlTurns: 2 });
    // Refreshed rather than skipped, so it survives another two turns.
    expect(served(host)).toEqual(["browse now"]);
    expect(served(host)).toEqual(["browse now"]);
    expect(served(host)).toEqual([]);
  });

  it("lets a oneShot control through even when the text is already active", () => {
    const host = makeHost();
    setRunControl(host, "ambient", "check the tests");
    setRunControl(host, "urgent", "check the tests", { oneShot: true });
    expect(served(host)).toEqual(["check the tests", "check the tests"]);
    expireServedOneShotRunControls(host);
    expect(served(host)).toEqual(["check the tests"]);
  });

  it("seeds submit context and resets the auto-key counter", () => {
    const host = makeHost();
    for (let seq = 0; seq < 7; seq += 1) host.run.nextControlSeq();
    beginRunControls(host, [
      { role: "system", content: "ctx one" },
      { role: "system", content: "ctx two" }
    ]);
    expect(served(host)).toEqual(["ctx one", "ctx two"]);
    expect(nextRunControlKey(host, "post-effect")).toBe("post-effect:0");
  });

  it("classifies attachment evidence as informational and keeps it with a dominant recovery", () => {
    const host = makeHost();
    beginRunControls(host, [
      {
        role: "system",
        content:
          "[ATTACHMENT_EVIDENCE]\n- (document) `sheet.csv` → path=`uploads/current/sheet.csv`"
      }
    ]);
    const attachment = host.activeRunControls.get("context:0");
    expect(attachment?.signal?.kind).toBe("informational_note");
    expect(attachment?.signal?.dominant).toBe(false);
    setStructuredRunControl(host, "recovery-mode", {
      kind: "recovery-mode",
      mode: buildWriteRecoveryMode("src/app.ts")
    });
    const contents = served(host);
    expect(contents.some((content) => content.includes("[ATTACHMENT_EVIDENCE]"))).toBe(true);
    expect(contents.some((content) => content.includes("[RECOVERY MODE"))).toBe(true);
  });

  it("serves an oversized submit-context block instead of deferring it all submit", () => {
    // Routing user evidence (full-text DOC_CONTEXT) to history is the run
    // entry's job (orchestrator-run-entry.test.ts). What reaches the tail is
    // served: a block larger than the byte budget used to be deferred on every
    // turn and never arrived (skill directives, design eval 2026-10-09).
    const host = makeHost();
    const body = "[ACTIVE SKILL TURN DIRECTIVES]\n" + "x".repeat(24_000);
    beginRunControls(host, [
      { role: "system", content: "harness ctx" },
      { role: "system", content: body }
    ]);
    // Admitted alone on its turn; the small block waits one turn, then the
    // written oversized one costs nothing and is not written again.
    const first = withRunControls(host, []).map((m) => unwrapControlBody(String(m.content)));
    expect(first).toEqual([body]);
    const second = withRunControls(host, []).map((m) => unwrapControlBody(String(m.content)));
    expect(second).toEqual(["harness ctx"]);
  });

  it("caps auto-keyed controls so a long tool loop cannot unbounded-grow the tail", () => {
    const host = makeHost();
    for (let i = 0; i < MAX_AUTO_KEYED_RUN_CONTROLS + 8; i++) {
      setRunControl(host, nextRunControlKey(host, "post-effect"), `scaffold note ${i}`);
    }
    expect(listAutoCount(host)).toBe(MAX_AUTO_KEYED_RUN_CONTROLS);
    // Oldest entries dropped first — the newest remain.
    const contents = served(host);
    expect(contents[0]).toContain(`note ${8}`);
    expect(contents.at(-1)).toContain(`note ${MAX_AUTO_KEYED_RUN_CONTROLS + 7}`);
  });

  it("keeps attachment identity when auto-keyed count exceeds the cap", () => {
    const host = makeHost();
    beginRunControls(host, [
      {
        role: "system",
        content: "[ATTACHMENT_EVIDENCE]\npath=`uploads/current/a.csv`"
      }
    ]);
    for (let i = 0; i < MAX_AUTO_KEYED_RUN_CONTROLS + 4; i++) {
      setRunControl(host, nextRunControlKey(host, "post-effect"), `scaffold note ${i}`);
    }
    expect(host.activeRunControls.has("context:0")).toBe(true);
    expect(String(host.activeRunControls.get("context:0")?.message.content)).toContain(
      "[ATTACHMENT_EVIDENCE]"
    );
  });

  it("enforceAutoKeyedRunControlCap is idempotent at the limit", () => {
    const host = makeHost();
    for (let i = 0; i < MAX_AUTO_KEYED_RUN_CONTROLS; i++) {
      setRunControl(host, `post-effect:${i}`, `note ${i}`);
    }
    expect(enforceAutoKeyedRunControlCap(host)).toBe(0);
    expect(listAutoCount(host)).toBe(MAX_AUTO_KEYED_RUN_CONTROLS);
  });

  it("keeps the done-gate verification recovery when another recovery is alive", () => {
    const host = makeHost();
    // A write recovery from an earlier turn is still inside its TTL.
    setStructuredRunControl(
      host,
      "write-recovery",
      { kind: "recovery-mode", mode: buildWriteRecoveryMode("src/a.ts") },
      { ttlTurns: 3 }
    );
    // The done gate then publishes the verification recovery as rendered text.
    setStructuredRunControl(host, "auto-verify", {
      kind: "text",
      family: "recovery",
      summary: buildRecoveryModeMessage(
        buildVerificationBlockedRecoveryMode("Final auto-verification found remaining failures."),
        { steering: "verbose" }
      )
    });

    // Two classifiers used to disagree here: the structured pass called it a
    // recovery and deleted the older entries, then the text pass re-read the
    // word "verification" out of the prose, demoted it, and dropped it — the
    // turn ended up with no verification voice at all.
    const tail = served(host);
    expect(tail).toHaveLength(1);
    expect(tail[0]).toContain("[RECOVERY MODE: verification_blocked]");
    expect(host.activeRunControls.get("auto-verify")?.signal?.kind).toBe("recovery");
    expect(host.activeRunControls.has("write-recovery")).toBe(true);
  });

  it("serves at most one dominant control regardless of registration order", () => {
    const orderings: Array<Array<[string, string]>> = [
      [
        ["auto-verify", "[AUTO VERIFY] checks failed"],
        [
          "recovery-mode",
          buildRecoveryModeMessage(buildExploreRecoveryMode(4), { steering: "verbose" })
        ]
      ],
      [
        [
          "recovery-mode",
          buildRecoveryModeMessage(buildExploreRecoveryMode(4), { steering: "verbose" })
        ],
        ["auto-verify", "[AUTO VERIFY] checks failed"]
      ]
    ];
    for (const ordering of orderings) {
      const host = makeHost();
      for (const [key, content] of ordering) setRunControl(host, key, content);
      const dominant = served(host).filter(
        (text) => text.includes("[RECOVERY MODE:") || text.includes("[AUTO VERIFY]")
      );
      expect(dominant).toHaveLength(1);
      // Recovery outranks verification follow-up either way round.
      expect(dominant[0]).toContain("[RECOVERY MODE: discovery_stall]");
    }
  });

  it("refreshes insertion order when an existing key is replaced", () => {
    const host = makeHost();
    setRunControl(host, "first", "[RECOVERY MODE: first] first", { family: "recovery" });
    setRunControl(host, "second", "[RECOVERY MODE: second] second", { family: "recovery" });
    setRunControl(host, "first", "[RECOVERY MODE: first] refreshed", { family: "recovery" });

    const tail = served(host);
    expect(tail).toEqual(["[RECOVERY MODE: first] refreshed"]);
  });

  it("retires older RecoveryMode kinds when a newer active mode is published", () => {
    const host = makeHost();
    const first = buildWriteRecoveryMode("src/first.ts");
    const second = buildVerificationBlockedRecoveryMode("the final check failed");

    setStructuredRunControl(host, "first-recovery", { kind: "recovery-mode", mode: first });
    setStructuredRunControl(host, "second-recovery", { kind: "recovery-mode", mode: second });

    expect(host.run.activeLoopCtx?.activeRecoveryMode?.kind).toBe(second.kind);
    expect(host.activeRunControls.has("first-recovery")).toBe(false);
    expect(served(host)).toHaveLength(1);
    expect(served(host)[0]).toContain(`[RECOVERY MODE: ${second.kind}]`);
  });

  it("retires the model-facing recovery when the active mode is cleared", () => {
    const host = makeHost();
    const mode = buildWriteRecoveryMode("src/app.ts");
    setStructuredRunControl(host, "recovery", { kind: "recovery-mode", mode });

    host.run.activeLoopCtx!.clearRecoveryMode();
    expect(served(host)).toEqual([]);
    expect(host.activeRunControls.has("recovery")).toBe(false);
  });

  it("does not burn a suppressed control's one-shot budget", () => {
    const host = makeHost();
    setStructuredRunControl(host, "recovery-mode", {
      kind: "recovery-mode",
      mode: buildExploreRecoveryMode(3)
    });
    setRunControl(host, "turn-efficiency", "[TURN EFFICIENCY: batch reads] batch reads", {
      oneShot: true,
      family: "optimization_nudge"
    });

    expect(served(host)).toHaveLength(1);
    expireServedOneShotRunControls(host);
    // Silenced, not spent: once the recovery expires the nudge still gets a turn.
    host.activeRunControls.delete("recovery-mode");
    expect(served(host)).toEqual(["[TURN EFFICIENCY: batch reads] batch reads"]);
  });

  it("expires an expiring control that never won a turn", () => {
    const host = makeHost();
    setStructuredRunControl(host, "recovery-mode", {
      kind: "recovery-mode",
      mode: buildExploreRecoveryMode(3)
    });
    setRunControl(host, "turn-efficiency", "[TURN EFFICIENCY: batch reads] batch reads", {
      oneShot: true,
      family: "optimization_nudge"
    });

    // Silenced every turn by the stronger recovery. Non-destructive suppression
    // must not mean "waits forever" — by now the situation that produced it is
    // several turns old.
    for (let turn = 0; turn <= MAX_TURNS_ALIVE_UNSERVED; turn++) {
      expect(served(host)).toHaveLength(1);
    }
    expect(host.activeRunControls.has("turn-efficiency")).toBe(false);
  });

  it("removes a served oneShot on the next text-only turn without expireServedOneShot (M5)", () => {
    const host = makeHost();
    setRunControl(host, "empty-response", "Call a tool or answer.", { oneShot: true });
    expect(served(host)).toEqual(["Call a tool or answer."]);
    // Previously only expireServedOneShotRunControls (tool path) deleted this;
    // a text-only follow-up would re-serve the "one-shot".
    expect(host.activeRunControls.has("empty-response")).toBe(false);
    expect(served(host)).toEqual([]);
  });

  it("retires a resolved write-recovery so verification can speak (M1)", () => {
    const host = makeHost();
    setStructuredRunControl(host, "write-recovery", {
      kind: "recovery-mode",
      mode: buildWriteRecoveryMode("src/a.ts")
    });
    setStructuredRunControl(host, "auto-verify", {
      kind: "advisory",
      family: "verification_follow_up",
      summary: "[AUTO VERIFY] all checks passed",
      exitCondition: "verification stays green"
    });
    // Dominant recovery wins; verification is suppressed.
    const first = served(host);
    expect(first).toHaveLength(1);
    expect(first[0]).toContain("[RECOVERY MODE:");

    retireRecoveryRunControl(host, "write-recovery");
    // Next serve pass drops the resolved recovery and lets verification through.
    const tail = served(host);
    expect(tail.some((t) => t.includes("[AUTO VERIFY]"))).toBe(true);
    expect(host.activeRunControls.has("write-recovery")).toBe(false);
  });

  it("retires a oneShot recovery-mode voice when the high-rung episode clears", () => {
    const host = makeHost();
    const mode = buildDiscoveryCraftRecoveryMode("src/a.ts", ["search_project_knowledge"]);
    setStructuredRunControl(
      host,
      "recovery-mode",
      { kind: "recovery-mode", mode },
      { oneShot: true, ttlTurns: 2 }
    );
    expect(host.activeRunControls.has("recovery-mode")).toBe(true);
    expect(host.run.activeLoopCtx!.activeRecoveryMode?.kind).toBe("discovery_craft");

    clearHighRungRecoveryEpisode(host.run.activeLoopCtx!);
    const tail = served(host);
    expect(tail.some((content) => content.includes("[RECOVERY MODE: discovery_craft]"))).toBe(
      false
    );
    expect(host.activeRunControls.has("recovery-mode")).toBe(false);
  });

  it("retires a dominant recovery control via predicate without registrar help (docs §15.3)", () => {
    const host = makeHost();
    host.run.activeLoopCtx!.qaGateState.anchorRecoveryRequired = true;
    setRunControl(host, "recovery:anchor-test", "[RECOVERY] fix the anchor", {
      family: "recovery",
      isResolved: (ctx) => !ctx.anchorRecoveryRequired
    });
    withRunControls(host, []);
    expect(host.activeRunControls.has("recovery:anchor-test")).toBe(true);

    host.run.activeLoopCtx!.qaGateState.anchorRecoveryRequired = false;
    withRunControls(host, []);
    expect(host.activeRunControls.has("recovery:anchor-test")).toBe(false);
  });

  it("retires a deferred tabular redirect after analysis evidence before it dominates again", () => {
    const host = makeHost();
    const loopCtx = host.run.activeLoopCtx!;
    loopCtx.seedAttachmentPaths([
      {
        path: "uploads/current/sales.csv",
        filename: "sales.csv",
        kind: "document",
        analysisReady: true
      }
    ]);
    setRunControl(host, "safety-block", "[BLOCKED] resolve the blocking safety condition", {
      family: "safety_block"
    });
    setRunControl(host, "tabular-read-redirect", "[TABULAR READ REDIRECT] call run_analysis", {
      oneShot: true,
      family: "recovery",
      isResolved: tabularReadRedirectResolutionPredicate(loopCtx, "attachment-submit")
    });

    const deferred = selectRunControls(host).map((c) => c.message);
    expect(deferred).toHaveLength(1);
    expect(String(deferred[0]?.content)).toContain("BLOCKED");
    expect(host.activeRunControls.has("tabular-read-redirect")).toBe(true);

    loopCtx.evidenceLedger.append({
      checkId: ATTACHMENT_DERIVED_RESULT_CHECK_ID,
      checkVersion: "1",
      subject: ["uploads/current/sales.csv"],
      outcome: "pass",
      summary: "analysis passed",
      identity: {
        subjectHashes: { "uploads/current/sales.csv": "missing" },
        checkArgsHash: attachmentAnalysisCheckArgsHash("inspect"),
        epoch: "attachment-submit"
      }
    });

    const afterPass = selectRunControls(host).map((c) => c.message);
    expect(host.activeRunControls.has("tabular-read-redirect")).toBe(false);
    expect(afterPass).toHaveLength(1);
    expect(String(afterPass[0]?.content)).toContain("BLOCKED");
  });

  it("retires a deferred explore demotion once progress clears its streak", () => {
    const host = makeHost();
    host.run.activeLoopCtx!.explore.setTurns(EXPLORE_THINKING_DEMOTE_AFTER);
    setRunControl(host, "recovery", "[RECOVERY MODE: write] act", { family: "recovery" });
    setStructuredRunControl(
      host,
      "explore-thinking-demote",
      {
        kind: "advisory",
        family: "optimization_nudge",
        summary: "[EXPLORE → ACT] stop rereading"
      },
      {
        oneShot: true,
        ttlTurns: 2,
        isResolved: (ctx) => (ctx.exploreOnlyTurns ?? 0) < EXPLORE_THINKING_DEMOTE_AFTER
      }
    );

    // Arbitration defers the one-shot while recovery owns the turn; it must
    // remain pending rather than burning its one-shot budget unheard.
    expect(served(host)).toEqual(["[RECOVERY MODE: write] act"]);
    expect(host.activeRunControls.has("explore-thinking-demote")).toBe(true);

    // A new subject/action resets the explore streak. Resolution runs before
    // arbitration/byte clamping, so the deferred entry disappears immediately.
    host.run.activeLoopCtx!.explore.setTurns(0);
    expect(served(host)).toEqual(["[RECOVERY MODE: write] act"]);
    expect(host.activeRunControls.has("explore-thinking-demote")).toBe(false);
  });

  it("retires a byte-deferred explore demotion when the streak clears", () => {
    const host = makeHost();
    host.run.activeLoopCtx!.explore.setTurns(EXPLORE_THINKING_DEMOTE_AFTER);
    beginRunControls(host, [
      { role: "system", content: `[ATTACHMENT_EVIDENCE]\n${"x".repeat(3_000)}` }
    ]);
    setRunControl(host, "explore-thinking-demote", "[EXPLORE → ACT] stop rereading", {
      oneShot: true,
      ttlTurns: 2,
      family: "optimization_nudge",
      isResolved: (ctx) => (ctx.exploreOnlyTurns ?? 0) < EXPLORE_THINKING_DEMOTE_AFTER
    });

    expect(served(host).some((text) => text.includes("EXPLORE → ACT"))).toBe(false);
    expect(host.activeRunControls.has("explore-thinking-demote")).toBe(true);

    host.run.activeLoopCtx!.explore.setTurns(0);
    expect(served(host).some((text) => text.includes("EXPLORE → ACT"))).toBe(false);
    expect(host.activeRunControls.has("explore-thinking-demote")).toBe(false);
  });

  it("routes steering-channel messages to run-controls, not history (docs §17.2)", () => {
    const host = makeHost();
    const historyAppends: string[] = [];
    const sink = {
      addSystemMessage: (content: string, channel: HarnessMessageChannel) =>
        routeHarnessMessage(
          {
            onHistory: (c) => historyAppends.push(c),
            onSteering: (controlKey, c) => setRunControl(host, controlKey, c)
          },
          content,
          channel
        )
    };
    sink.addSystemMessage("[NUDGE] prefer targeted edits", steeringChannel("nudge:test"));
    expect(historyAppends).toHaveLength(0);
    expect(host.activeRunControls.has("nudge:test")).toBe(true);
  });

  it("steeringChannel requires a named controlKey (A4 migration helper)", () => {
    expect(steeringChannel("recovery-mode")).toEqual({
      channel: "steering",
      controlKey: "recovery-mode"
    });
  });

  it("does not stale-delete a suppressed verification_follow_up (L25)", () => {
    const host = makeHost();
    setStructuredRunControl(host, "write-recovery", {
      kind: "recovery-mode",
      mode: buildWriteRecoveryMode("src/a.ts")
    });
    setStructuredRunControl(
      host,
      "auto-verify",
      {
        kind: "advisory",
        family: "verification_follow_up",
        summary: "[AUTO VERIFY] all checks passed",
        exitCondition: "verification stays green"
      },
      { oneShot: true }
    );

    for (let turn = 0; turn <= MAX_TURNS_ALIVE_UNSERVED + 2; turn++) {
      served(host);
    }
    // Still waiting — not deleted as stale while the dominant recovery lives.
    expect(host.activeRunControls.has("auto-verify")).toBe(true);
  });

  it("clearRecoveryMode retires the matching recovery control and keeps unrelated notes", () => {
    const host = makeHost();
    const ctx = host.run.activeLoopCtx!;
    const mode = buildWriteRecoveryMode("src/a.ts");
    expect(ctx.armRecoveryMode(mode).outcome).toBe("armed");
    setStructuredRunControl(host, "write-recovery", { kind: "recovery-mode", mode });
    setRunControl(host, "contracts", "[PROJECT CONTRACTS] ok");
    const first = served(host);
    expect(first.some((text) => text.includes("[RECOVERY MODE:"))).toBe(true);
    expect(host.activeRunControls.has("write-recovery")).toBe(true);

    ctx.clearRecoveryMode();
    const tail = served(host);
    expect(host.activeRunControls.has("write-recovery")).toBe(false);
    expect(tail.some((text) => text.includes("[PROJECT CONTRACTS]"))).toBe(true);
    expect(tail.some((text) => text.includes("[RECOVERY MODE:"))).toBe(false);
  });

  it("armed recovery is the candidate seen by control arbitration", () => {
    const host = makeHost();
    const ctx = host.run.activeLoopCtx!;
    const mode = buildWriteRecoveryMode("src/a.ts");
    expect(ctx.armRecoveryMode(mode).outcome).toBe("armed");
    setStructuredRunControl(host, "write-recovery", { kind: "recovery-mode", mode });
    setStructuredRunControl(host, "auto-verify", {
      kind: "advisory",
      family: "verification_follow_up",
      summary: "[AUTO VERIFY] all checks passed",
      exitCondition: "verification stays green"
    });
    const first = served(host);
    expect(first).toHaveLength(1);
    expect(first[0]).toContain("[RECOVERY MODE:");
  });

  it("demotes a steered recovery to a one-shot non-dominant advisory", () => {
    const host = makeHost({
      taskHarness: { ...defaultTaskHarnessContext(), servingClass: "hosted" }
    });
    const ctx = host.run.activeLoopCtx!;
    const mode = buildWriteRecoveryMode("src/a.ts");
    setStructuredRunControl(host, "write-recovery", { kind: "recovery-mode", mode });
    expect(stateOf(host, "write-recovery")?.kind).toBe("advisory");
    expect(host.activeRunControls.get("write-recovery")?.signal?.dominant).toBe(false);
    const first = served(host);
    expect(first).toHaveLength(1);
    expect(first[0]).not.toContain("[RECOVERY MODE:");
    expect(ctx.activeRecoveryMode).toBeNull();
    expect(served(host)).toEqual([]);
  });

  it("does not emit a recovery control when evidence-gated arming is skipped", () => {
    const host = makeHost();
    const ctx = host.run.activeLoopCtx!;
    ctx.scaffold.seed({
      stackBootstrapped: false,
      scaffoldEstablished: false,
      greenfieldMode: false
    });
    const mode = {
      kind: "greenfield_bootstrap" as const,
      summary: "Bootstrap the empty workspace.",
      requiredNextAction: "write_known_path" as const,
      exitCondition: "the scaffold exists"
    };
    setStructuredRunControl(host, "greenfield-bootstrap", { kind: "recovery-mode", mode });
    expect(ctx.activeRecoveryMode).toBeNull();
    expect(host.activeRunControls.has("greenfield-bootstrap")).toBe(false);
  });

  it("delivers a transient mode as a one-shot advisory while another contract stands", () => {
    const host = makeHost();
    const ctx = host.run.activeLoopCtx!;
    const standing = buildModifiedReadRecoveryMode(["src/a.ts"], "replace");
    setStructuredRunControl(host, "modified-read-recovery", {
      kind: "recovery-mode",
      mode: standing
    });
    expect(ctx.activeRecoveryMode?.kind).toBe("modified_read");

    const transient = buildStreamRetryRecoveryMode("The write path was cut off mid-argument.");
    setStructuredRunControl(host, "stream-retry", { kind: "recovery-mode", mode: transient });
    // The contract slot is untouched…
    expect(ctx.activeRecoveryMode?.kind).toBe("modified_read");
    // …but the model still hears why its last generation failed, once.
    expect(stateOf(host, "stream-retry")?.kind).toBe("advisory");
    expect(served(host).some((body) => body.includes("The write path was cut off"))).toBe(true);
    // One-shot: the next turn hears the standing contract again.
    const next = served(host);
    expect(next.some((body) => body.includes("The write path was cut off"))).toBe(false);
    expect(next.some((body) => body.includes("[RECOVERY MODE:"))).toBe(true);
  });

  it("speaks a skipped mode once as an advisory without taking the contract slot", () => {
    const host = makeHost();
    const ctx = host.run.activeLoopCtx!;
    const standing = buildModifiedReadRecoveryMode(["src/a.ts"], "replace");
    setStructuredRunControl(host, "modified-read-recovery", {
      kind: "recovery-mode",
      mode: standing
    });
    setStructuredRunControl(host, "recovery-mode", {
      kind: "recovery-mode",
      mode: buildExploreRecoveryMode(5, "change")
    });
    // The contract slot stays with the standing mode…
    expect(ctx.activeRecoveryMode).toEqual(standing);
    // …but the failed attempt is no longer silent: a one-shot advisory carries
    // the guidance, so the retry cannot be byte-identical to the last request.
    const entry = host.activeRunControls.get("recovery-mode");
    expect(entry?.state?.kind).toBe("advisory");
    expect(entry?.state?.kind === "advisory" ? entry.state.family : undefined).toBe("recovery");
    expect(entry?.oneShot).toBe(true);
  });

  it("serves a skipped mode beside the standing contract when both share one key", () => {
    const host = makeHost();
    const standing = buildModifiedReadRecoveryMode(["src/a.ts"], "replace");
    setStructuredRunControl(host, "recovery-mode", { kind: "recovery-mode", mode: standing });
    setStructuredRunControl(host, "recovery-mode", {
      kind: "recovery-mode",
      mode: buildExploreRecoveryMode(5, "change")
    });
    // The contract's entry is untouched…
    expect(host.activeRunControls.get("recovery-mode")?.state).toMatchObject({
      kind: "recovery-mode",
      mode: standing
    });
    // …and the advisory is its own one-shot entry.
    const advisory = host.activeRunControls.get("recovery-mode:advisory");
    expect(advisory?.state?.kind).toBe("advisory");
    expect(advisory?.oneShot).toBe(true);
  });

  it("records run-control lifecycle in the replay trace (docs §15.6)", () => {
    const events: Array<{ type: string; action?: string; controlKey?: string }> = [];
    const host = makeHost();
    (host as { traceRecorder?: unknown }).traceRecorder = {
      record: (e: { type: string }) => events.push(e as never)
    };
    setRunControl(host, "test:lifecycle", "note text", { oneShot: true });
    withRunControls(host, []); // serves once
    withRunControls(host, []); // oneShot expiry
    const actions = events
      .filter((e) => e.type === "run_control" && e.controlKey === "test:lifecycle")
      .map((e) => e.action);
    expect(actions).toContain("set");
    expect(actions).toContain("expire_oneshot");
    expect(actions).not.toContain("serve" as never); // no per-turn noise
  });
});
