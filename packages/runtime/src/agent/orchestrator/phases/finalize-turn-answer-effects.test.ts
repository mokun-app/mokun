/** The ordered effects of the pipeline's discard gates and the text-only recovery, per branch. */

import { describe, expect, it } from "vitest";

import { buildFinalTurnGateContext, type FinalTurnGateContext } from "../final-turn-gates.js";
import { recoverTextOnlyAssistantTurn, runFinalTurnGates } from "./finalize-turn-gate-pipeline.js";
import { DRAFT, effectWorld } from "./finalize-turn-effects-test-support.js";

function context(
  signals: Partial<FinalTurnGateContext["signals"]> = {},
  input: Partial<Parameters<typeof buildFinalTurnGateContext>[0]> = {}
): FinalTurnGateContext {
  const built = buildFinalTurnGateContext({
    responseMode: "code",
    trimmed: DRAFT,
    reasoningContent: "",
    consecutiveText: 1,
    webIntent: {} as never,
    hasWebSearchTool: false,
    hasWebCollectTool: false,
    webResearchRanInHistory: false,
    preferredEditFormat: "replace",
    offeredToolNames: new Set<string>(),
    servingClass: "local_fragile",
    ...input
  });
  return { ...built, signals: { ...built.signals, ...signals } };
}

const pipeline = (
  run: ReturnType<typeof effectWorld>,
  gateContext: FinalTurnGateContext
): Promise<string[]> =>
  run.effectsOf(() => runFinalTurnGates(run.host, run.tctx, run.answer, gateContext));

const DROPPED = "draft dropped from history";

/** The draft is taken out of history and off the screen. */
const takenBack = (code: string, how = "visible", forced = "") => [
  DROPPED,
  `trace turn_discarded ${code}`,
  `draft discarded ${code} (${how})${forced}`,
  "output restored"
];

const keptVisible = [`turn_ended draft×1: ${DRAFT}`, "commit latch cleared"];

describe.each([
  {
    gate: "background-shell-pending",
    ctx: () =>
      context(
        {},
        { pendingBackgroundShellTasks: [{ id: "t1", status: "running", kind: "shell" }] }
      ),
    code: "background_shell_pending",
    control: "background-shell-pending",
    limit: 3,
    keepsVisible: true
  },
  {
    gate: "xml-remnant",
    ctx: () => context({ hasXmlToolCallRemnant: true }),
    code: "xml_tool_remnant",
    control: "xml-tool-recovery",
    limit: 3,
    keepsVisible: false
  },
  {
    gate: "numeric-claims",
    ctx: () =>
      context(
        {},
        {
          responseMode: "chat",
          trimmed: "The total rose from 4.200 to 5.300 (26 %).",
          documentEvidence: {
            documentToolsRan: true,
            values: new Set(["1"]),
            passages: []
          } as never
        }
      ),
    code: "unverified_numbers",
    control: "unverified-numbers",
    limit: 1,
    keepsVisible: true
  }
])("discard gate effects: $gate", ({ gate, ctx, code, control, limit, keepsVisible }) => {
  const key = `final_turn_gate:${gate}`;
  const spent = `spend ${key} 1/${limit}`;
  const steered = [`control ${control} one-shot`, `=> retry ${key}`];

  it("takes the draft back, then steers", async () => {
    expect(await pipeline(effectWorld(), ctx())).toEqual([spent, ...takenBack(code), ...steered]);
  });

  it("handles a watched draft, then steers", async () => {
    const draft = keepsVisible
      ? keptVisible
      : [
          DROPPED,
          `trace turn_discarded ${code}`,
          `draft discarded ${code} (silent)`,
          "commit latch cleared",
          "output restored"
        ];
    expect(await pipeline(effectWorld({ streaming: true }), ctx())).toEqual([
      spent,
      ...draft,
      ...steered
    ]);
  });

  it("lets the answer through once its budget is spent, spending nothing more", async () => {
    const run = effectWorld();
    for (let attempt = 0; attempt < limit; attempt++) await pipeline(run, ctx());
    expect(await pipeline(run, ctx())).toEqual(["=> fallthrough"]);
  });
});

describe("text-only recovery effects", () => {
  const plan = () =>
    context({
      endsWithIntroducer: true,
      answerLength: 100,
      shouldRecoverTextOnlyToolPlan: true
    });
  const KEY = "text_only_tool_plan";
  const spent = `spend ${KEY} 1/1`;
  const forcedChoice = "tool choice required";
  const control = "control text-only-recovery one-shot";

  it("requires a tool choice, takes the draft back, then steers", async () => {
    expect(await pipeline(effectWorld(), plan())).toEqual([
      spent,
      forcedChoice,
      ...takenBack("text_only_no_action", "visible", " forced=false"),
      control,
      `=> retry ${KEY}`
    ]);
  });

  it("records that the tool choice was already forced", async () => {
    const run = effectWorld();
    Object.assign(run.tctx, { forceRequiredToolChoiceThisTurn: true });
    expect(await pipeline(run, plan())).toContain(
      "draft discarded text_only_no_action (visible) forced=true"
    );
  });

  it("keeps a watched draft and still forces the tool choice", async () => {
    expect(await pipeline(effectWorld({ streaming: true }), plan())).toEqual([
      spent,
      forcedChoice,
      ...keptVisible,
      control,
      `=> retry ${KEY}`
    ]);
  });

  it("delivers once its budget is spent", async () => {
    const run = effectWorld();
    await pipeline(run, plan());
    expect(await pipeline(run, plan())).toEqual([`denied ${KEY} 2/1`, "=> deliver"]);
  });

  it("returns the recovery to a caller of its own, and null once spent", async () => {
    const run = effectWorld();
    const recover = () =>
      run.effectsOf(() =>
        recoverTextOnlyAssistantTurn(run.host, run.tctx, run.answer, "Call the tool.", "no_call")
      );
    expect(await recover()).toEqual([
      spent,
      forcedChoice,
      ...takenBack("no_call", "visible", " forced=false"),
      control,
      `=> recovery ${KEY}`
    ]);
    expect(await recover()).toEqual([`denied ${KEY} 2/1`, "=> null"]);
  });
});
