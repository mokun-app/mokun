/**
 * For tests only: a run whose finalize-phase effects are written down in the
 * order they happen. Run controls, the draft rollback, the history, the policy
 * engine and the recovery engine are the real ones; a host member only records.
 */

import type { AgentEventEmitter } from "../../events.js";
import { HarnessPolicyEngine } from "../../policy/policy-engine.js";
import { HistoryManager } from "../history/history-manager.js";
import { discardVisibleAssistantTurn, emitTurnEndedToClient } from "../chat-draft-presentation.js";
import { RecoveryEngine } from "../../turn/run/recovery-engine.js";
import {
  recordOutcomeAwareQaNudge,
  recordRecovery,
  recoveryCount
} from "../recovery/recovery-facade.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { SubmitCounterState } from "../host-submit-counters-state.js";
import { SubmitInputState } from "../host-submit-input-state.js";
import { hostStub } from "../host-stub-test-support.js";
import type { RunControlEntry } from "./run-control-types.js";
import { retryCause } from "./complete-turn.js";
import { rollbackAssistantTurnOutput } from "./finalize-turn-discard.js";
import type { CompletionGateOptions } from "./finalize-turn-qa-gate.js";
import type { CommitAnswerHost } from "./finalize-turn.js";
import type { TurnContext } from "./types.js";

export const DRAFT = "The report is ready.";

export interface EffectWorldOptions {
  /** The draft is on the user's screen and not committed yet. */
  streaming?: boolean;
  workspaceRoot?: string;
  files?: string[];
}

type Method = (...args: never[]) => unknown;

/** Runs `note` with the arguments ahead of every call of `target[name]`. */
function observe<T extends object>(
  target: T,
  name: keyof T,
  note: (...args: unknown[]) => void
): void {
  const real = (target[name] as Method).bind(target);
  target[name] = ((...args: never[]) => {
    note(...args);
    return real(...args);
  }) as T[keyof T];
}

class LoggedControls extends Map<string, RunControlEntry> {
  constructor(private readonly log: (line: string) => void) {
    super();
  }

  override set(key: string, entry: RunControlEntry): this {
    const traits = [entry.oneShot ? " one-shot" : "", entry.isResolved ? " with-predicate" : ""];
    this.log(`control ${key}${traits.join("")}`);
    return super.set(key, entry);
  }

  override delete(key: string): boolean {
    if (this.has(key)) this.log(`control ${key} removed`);
    return super.delete(key);
  }
}

/** The first line of the text itself, past the wrapper a harness notice is written in. */
const firstLine = (text: string): string =>
  text.split("\n").find((line) => !line.startsWith("<")) ?? "";

/** The fields of the two turn events a line is written from. */
interface TurnEvent {
  type: string;
  content?: string;
  silent?: boolean;
  audit?: { code?: string; forcedToolChoice?: boolean };
}

function eventLine(event: TurnEvent): string {
  if (event.type === "turn_ended") {
    const content = event.content ?? "";
    const copies = content.split(DRAFT).length - 1;
    const label = content.includes("Unverified model progress report") ? " [unverified]" : "";
    return `turn_ended draft×${copies}: ${firstLine(content)}${label}`;
  }
  if (event.type === "turn_discarded") {
    const how = event.silent ? "silent" : "visible";
    const forced = event.audit?.forcedToolChoice;
    const choice = forced === undefined ? "" : ` forced=${forced}`;
    return `draft discarded ${event.audit?.code ?? ""} (${how})${choice}`;
  }
  return `event ${event.type}`;
}

function observeRun(loopCtx: LoopTurnContext, log: (line: string) => void): void {
  observe(loopCtx, "armRecoveryMode", (mode) => log(`arm ${(mode as { kind: string }).kind}`));
  observe(loopCtx.output, "setAwaitingClientCommit", (awaiting) => {
    if (!awaiting) log("commit latch cleared");
  });
  observe(loopCtx.output, "restore", () => log("output restored"));
  observe(loopCtx.steering, "requireToolChoiceNextTurn", () => log("tool choice required"));
  observe(loopCtx.steering, "holdOpenWorkNote", () => log("open work note held"));
  observe(loopCtx.steering, "markOpenWorkAccepted", () => log("open work accepted"));
  observe(loopCtx.verify, "clearHarnessVerified", () => log("verified state cleared"));
}

function observeHistory(history: HistoryManager, log: (line: string) => void): void {
  observe(history, "addMessage", (message) => {
    const { role, content } = message as { role: string; content: string };
    log(`history ${role}: ${firstLine(content)}`);
  });
  observe(history, "dropLastAssistantTextTurn", () => log("draft dropped from history"));
}

type Log = (line: string) => void;

/** The real history and loop context of a run holding one unfinished answer. */
function recordedRun(options: EffectWorldOptions, eventEmitter: object, log: Log) {
  const history = new HistoryManager(
    "agent-effects",
    eventEmitter as AgentEventEmitter,
    {} as never,
    async () => ({ modelId: "invented-model" }) as never,
    0.8
  );
  history.addMessage({ role: "user", content: "Write the report." });
  history.addMessage({ role: "assistant", content: DRAFT });
  const loopCtx = new LoopTurnContext();
  loopCtx.output.restore({ totalOutput: "Before.\n", lastSubstantialDeliverable: "" });
  if (options.streaming) loopCtx.output.setAwaitingClientCommit(true);
  for (const file of options.files ?? []) loopCtx.files.noteFileWrite(file, "workspace_replace");
  observeRun(loopCtx, log);
  observeHistory(history, log);
  return { history, loopCtx };
}

/** The host members that only record, beside the real run controls and policy engine. */
function recordingMembers(loopCtx: LoopTurnContext, log: Log) {
  const submitInput = new SubmitInputState();
  submitInput.beginTrace("submit-effects", undefined);
  return {
    id: "agent-effects",
    responseMode: "code",
    finalQaGateMode: "proportional",
    submitInput,
    submitCounters: new SubmitCounterState(),
    recoveryEngine: new RecoveryEngine((event) => {
      const verdict = event.allowed ? "spend" : "denied";
      log(`${verdict} ${event.budgetKey} ${event.attempt}/${event.limit}`);
    }),
    activeRunControls: new LoggedControls(log),
    controlDeliveries: new Map(),
    run: { activeLoopCtx: loopCtx, activeRecoverySubmitId: "submit-effects" },
    policyEngine: new HarnessPolicyEngine((decision) =>
      log(`policy ${decision.guardId} ${decision.verdict.kind}`)
    ),
    traceRecorder: {
      record: (row: { type: string; code?: string; reason?: string }) => {
        if (row.type === "turn_discarded") log(`trace turn_discarded ${row.code}`);
        if (row.type === "state_transition") log(`trace ${row.reason}`);
      }
    },
    turnState: { current: "verifying", isTerminal: () => false },
    transitionTurn: (phase: string, reason?: string) => log(`phase ${phase} ${reason}`),
    registry: { all: () => [{ name: "workspace_verify_project" }] },
    unresolvedPartialDeliverables: new Map<string, unknown>(),
    subAgentHandler: { pendingBackground: () => [] },
    owner: {
      getTodos: (): unknown[] => [],
      getActiveTodoObligationEpochId: () => null
    } as Record<string, unknown>
  };
}

/** Wires the host methods the gates call to the real presentation and recovery functions. */
function wireHostMethods(members: object): void {
  const facadeHost = members as Parameters<typeof recordRecovery>[0];
  const bound =
    (method: Method, host: object) =>
    (...args: unknown[]) =>
      method(...([host, ...args] as never[]));
  Object.assign(members, {
    discardVisibleAssistantTurn: bound(discardVisibleAssistantTurn as Method, members),
    emitTurnEndedToClient: bound(emitTurnEndedToClient as Method, members),
    recordRecovery: bound(recordRecovery as Method, facadeHost),
    recordOutcomeAwareQaNudge: bound(recordOutcomeAwareQaNudge as Method, facadeHost),
    recoveryCount: bound(recoveryCount as Method, facadeHost)
  });
}

export function effectWorld(options: EffectWorldOptions = {}) {
  const effects: string[] = [];
  const log: Log = (line) => void effects.push(line);
  const eventEmitter = { emit: (event: TurnEvent) => log(eventLine(event)) };
  const { history, loopCtx } = recordedRun(options, eventEmitter, log);
  const members = {
    ...recordingMembers(loopCtx, log),
    workspaceRoot: options.workspaceRoot ?? "/invented/workspace",
    history,
    eventEmitter
  };
  wireHostMethods(members);
  const host = hostStub<CommitAnswerHost>(members);
  const tctx = {
    loopCtx,
    abortSignal: new AbortController().signal,
    modelProfile: { verification: "eager", preferredEditFormat: "replace" },
    totalOutputBeforeTurn: "Before.\n",
    lastSubstantialDeliverableBeforeTurn: "",
    forceRequiredToolChoiceThisTurn: false,
    runBlocked: false
  } as unknown as TurnContext;
  const answer = { text: DRAFT, reasoningContent: undefined };
  const gate: CompletionGateOptions = {
    host,
    tctx,
    assistantText: DRAFT,
    discardCurrentAssistantTurn: (auditCode, discard) =>
      rollbackAssistantTurnOutput(host, tctx, answer, {
        kind: "completion_gate",
        auditCode,
        ...(discard?.recommitted ? { recommitted: true } : {})
      })
  };

  return {
    host,
    members,
    tctx,
    loopCtx,
    history,
    gate,
    answer,
    /** Runs one step and returns what it did, ending with what it returned. */
    async effectsOf(step: () => unknown): Promise<string[]> {
      effects.length = 0;
      const result = (await step()) as StepResult | null;
      return [...effects, `=> ${resultLine(result)}`];
    }
  };
}

type StepResult = { kind?: string; budgetKey?: string; recovery?: { budgetKey: string } };

function resultLine(result: StepResult | null): string {
  if (result === null) return "null";
  if (result.kind === "retry_turn") {
    const cause = retryCause(result as never);
    return cause.kind === "recovery" ? `retry ${cause.budgetKey}` : `continue ${cause.reason}`;
  }
  if (result.kind === "retry") return `retry ${result.recovery?.budgetKey}`;
  return result.budgetKey ? `recovery ${result.budgetKey}` : `${result.kind}`;
}
