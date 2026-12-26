import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import type { ContrastiveEmbedFn } from "../embeddings/contrastive-match.js";
import { detectTaskHarnessContext } from "./greenfield-task-detection.js";
import { classifyUserActClass } from "./task-harness/task-harness-act-class.js";
import {
  DELIVERABLE_FAMILY_ANTI,
  DELIVERABLE_FAMILY_EXAMPLES,
  resolveDeliverableFamily
} from "./task-harness/task-harness-deliverable-view.js";
import {
  SNIFF_VIEW_EXAMPLES,
  WEB_VIEW_ANTI,
  applyGoalPin,
  refineActClassSemantic,
  refineQualityPassRequested
} from "../embeddings/task-harness-semantic.js";
import {
  ACT_CLASS_ANTI,
  ACT_CLASS_EXAMPLES,
  SNIFF_ANTI
} from "../embeddings/act-class-prototypes.js";
import {
  actClassRunGoal,
  resolveOpenRunGoal,
  resolveResearchOnly,
  resolveSubmitWebIntent
} from "./task-harness/task-harness-submit-views.js";

/** Every prototype group gets its own axis; anti-examples share one. */
const AXIS_OF_TEXT = new Map<string, string>();
for (const example of ACT_CLASS_EXAMPLES) AXIS_OF_TEXT.set(example.text, `act:${example.label}`);
for (const [view, examples] of Object.entries(SNIFF_VIEW_EXAMPLES)) {
  for (const example of examples) AXIS_OF_TEXT.set(example.text, `sniff:${view}`);
}
for (const example of DELIVERABLE_FAMILY_EXAMPLES) {
  AXIS_OF_TEXT.set(example.text, `deliverable:${example.label}`);
}
for (const text of [
  ...ACT_CLASS_ANTI,
  ...SNIFF_ANTI,
  ...WEB_VIEW_ANTI,
  ...DELIVERABLE_FAMILY_ANTI
]) {
  if (!AXIS_OF_TEXT.has(text)) AXIS_OF_TEXT.set(text, "anti");
}
const AXES = [...new Set(AXIS_OF_TEXT.values())].sort();

/** Invented requests and the prototype group each one reads as. */
const PROMPTS: Record<string, string> = {
  "Keep going until every item of the backlog is cleared, no stopping": "act:until_done",
  "List every defect you can find in the parser but leave the code alone": "sniff:investigate",
  "Collect the prices from these three shop pages into one table": "sniff:collection",
  "Find out what the newest research says about solid-state batteries": "sniff:research",
  "Run a code quality scan and split the oversized files please": "sniff:quality",
  "Put together a quarterly dashboard for the sales team": "deliverable:dashboard",
  "Why does the parser reject an empty header row in this file": "act:ask"
};

interface Probe {
  embed: ContrastiveEmbedFn;
  maxDocumentCallsInFlight: () => number;
}

/** Deterministic vectors; every call takes a macrotask so overlapping views are visible. */
function probe(): Probe {
  let inFlight = 0;
  let peak = 0;
  const embed: ContrastiveEmbedFn = async (texts, kind) => {
    if (kind === "document") peak = Math.max(peak, ++inFlight);
    await new Promise<void>((resolve) => setImmediate(resolve));
    if (kind === "document") inFlight--;
    return texts.map((text) => {
      const axis = kind === "query" ? PROMPTS[text] : AXIS_OF_TEXT.get(text);
      return AXES.map((name) => (name === axis ? 1 : 0.01));
    });
  };
  return { embed, maxDocumentCallsInFlight: () => peak };
}

/** The views one after another, in the order the snapshot builder used to run them. */
async function sequentialViews(message: string, embedTexts: ContrastiveEmbedFn) {
  const lexical = classifyUserActClass(message, "existing", { hasSpecDocument: false });
  const refined = await refineActClassSemantic({
    lexical,
    occupancy: "existing",
    userMessage: message,
    embedTexts
  });
  const { actClass, untilDonePinned } = applyGoalPin(refined, false);
  const qualityPassRequested = await refineQualityPassRequested({
    lexical: false,
    userMessage: message,
    embedTexts
  });
  const webIntent = await resolveSubmitWebIntent(message, embedTexts);
  const runGoal = actClassRunGoal(actClass) ?? (await resolveOpenRunGoal(message, embedTexts));
  const deliverableFamily = await resolveDeliverableFamily(message, embedTexts);
  return {
    actClass,
    untilDonePinned,
    qualityPassRequested,
    webIntent,
    researchOnly: resolveResearchOnly(webIntent, actClass),
    runGoal,
    deliverableFamily
  };
}

describe("detectTaskHarnessContext run goal source", () => {
  it("names the act class, the overlay or the fail-open default as the decider", async () => {
    const root = await makeTempDir("mokun-goal-source-");
    await writeFile(path.join(root, "package.json"), '{"name":"goal-demo"}', "utf8");
    await writeFile(path.join(root, "index.ts"), "export const a = 1;\n", "utf8");
    const detect = (userMessage: string, embedTexts?: ContrastiveEmbedFn) =>
      detectTaskHarnessContext({
        workspaceRoot: root,
        userMessage,
        ...(embedTexts ? { embedTexts } : {})
      });

    const pinned = await detect(
      "Keep going until every item of the backlog is cleared, no stopping",
      probe().embed
    );
    expect([pinned.runGoal, pinned.runGoalSource]).toEqual(["change", "act_class"]);

    const investigate = await detect(
      "List every defect you can find in the parser but leave the code alone",
      probe().embed
    );
    expect(investigate.runGoal).toBe("investigate");
    expect(["act_class", "overlay"]).toContain(investigate.runGoalSource);

    // No prototype group matches: the overlay misses and `change` is only the default.
    const undecided = await detect("Rename the helper in the parser module", probe().embed);
    expect([undecided.actClass, undecided.runGoal, undecided.runGoalSource]).toEqual([
      "bounded_act",
      "change",
      "default"
    ]);

    const noOverlay = await detect("Rename the helper in the parser module");
    expect(noOverlay.runGoalSource).toBe("default");
  });
});

describe("detectTaskHarnessContext contrastive views", () => {
  it("gives the snapshot a sequential run gives, while the views share the embedding queue", async () => {
    const root = await makeTempDir("mokun-views-");
    await writeFile(path.join(root, "package.json"), '{"name":"views-demo"}', "utf8");
    await writeFile(path.join(root, "index.ts"), "export const a = 1;\n", "utf8");

    const outcomes = new Set<string>();
    for (const message of Object.keys(PROMPTS)) {
      const parallel = probe();
      const ctx = await detectTaskHarnessContext({
        workspaceRoot: root,
        userMessage: message,
        embedTexts: parallel.embed
      });
      const expected = await sequentialViews(message, probe().embed);

      expect({
        actClass: ctx.actClass,
        untilDonePinned: ctx.untilDonePinned,
        qualityPassRequested: ctx.qualityPassRequested,
        webIntent: ctx.webIntent,
        researchOnly: ctx.researchOnly,
        runGoal: ctx.runGoal,
        deliverableFamily: ctx.deliverableFamily
      }).toEqual(expected);
      expect(parallel.maxDocumentCallsInFlight()).toBeGreaterThan(2);
      outcomes.add(JSON.stringify(expected));
    }
    // The prompts exercise different answers, not one default seven times.
    expect(outcomes.size).toBeGreaterThanOrEqual(5);
  });
});
