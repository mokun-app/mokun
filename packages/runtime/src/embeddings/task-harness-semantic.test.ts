import { describe, expect, it } from "vitest";

import type { ContrastiveEmbedFn } from "./contrastive-match.js";
import {
  applyGoalPin,
  refineActClassSemantic,
  SNIFF_VIEW_EXAMPLES,
  refineFileAcquisitionIntent,
  refineInvestigateGoal,
  resolveWebIntentSemantic
} from "./task-harness-semantic.js";
import { ACT_CLASS_ANTI, ACT_CLASS_EXAMPLES } from "./act-class-prototypes.js";

function fakeEmbed(text: string): number[] {
  const t = text.toLowerCase();
  const until =
    /until done|jusqu|hasta que|fertig|終わ|做完|تنتهي|continue until|ne reviens pas/.test(t)
      ? 1
      : 0;
  const bug = /crash|unreadable|unlesbar|plante|クラッシュ|崩溃|illisible|vertauscht/.test(t)
    ? 1
    : 0;
  const green = /from scratch|von null|dossier vide|ゼロから|从零|empty folder|neue app/.test(t)
    ? 1
    : 0;
  const polish = /refine|enhance|polish|améliorer le design|impeccable/.test(t) ? 1 : 0;
  const ask = /what do you think|was denkst|explain why/.test(t) ? 1 : 0;
  const investigate =
    /sans rien modifier|do not change any|バグを一覧|liste-moi les problèmes/.test(t) ? 1 : 0;
  const acquisition = /télécharge|download the zip|zip をダウンロード|extraie/.test(t) ? 1 : 0;
  const localize = /où est définie|where is this function|どのファイルで定義/.test(t) ? 1 : 0;
  return [until, bug, green, polish, ask, investigate, acquisition, localize];
}

const embed: ContrastiveEmbedFn = async (texts) => texts.map(fakeEmbed);

/**
 * Act-class embedder keyed on prototype LABELS (from ACT_CLASS_EXAMPLES), so
 * rewording a prototype cannot silently change what these tests exercise.
 * Queries embed to the axis named per message below.
 */
const LABEL_AXES = ["until_done", "bug_report", "bounded_act", "ask", "anti"] as const;
const LABEL_BY_TEXT = new Map(ACT_CLASS_EXAMPLES.map((example) => [example.text, example.label]));
function actClassEmbed(queryAxis: Record<string, (typeof LABEL_AXES)[number]>): ContrastiveEmbedFn {
  const axis = (name: string | undefined) => LABEL_AXES.map((entry) => (entry === name ? 1 : 0));
  return async (texts, kind) =>
    texts.map((text) => {
      if (kind === "query") return axis(queryAxis[text]);
      if (ACT_CLASS_ANTI.includes(text)) return axis("anti");
      return axis(LABEL_BY_TEXT.get(text));
    });
}
const FR_UNTIL_DONE = "Ne reviens pas avant que ce soit fini, continue jusqu'au bout s'il te plaît";
const FR_CRASH = "Ça plante à l'enregistrement et le texte est illisible vraiment";
const POLISH = "please use the impeccable skill to refine and fix and enhance the design";
const FR_GREENFIELD = "Crée-moi une nouvelle application from scratch dans un dossier vide";
const actEmbed = actClassEmbed({
  [FR_UNTIL_DONE]: "until_done",
  [FR_CRASH]: "bug_report",
  [POLISH]: "anti",
  [FR_GREENFIELD]: "bounded_act"
});

describe("refineActClassSemantic", () => {
  it("promotes French until-done on a bounded_act miss", async () => {
    const actClass = await refineActClassSemantic({
      lexical: "bounded_act",
      occupancy: "existing",
      userMessage: FR_UNTIL_DONE,
      embedTexts: actEmbed
    });
    expect(actClass).toBe("until_done");
  });

  it("promotes a crash report that lexical EN/DE missed", async () => {
    const actClass = await refineActClassSemantic({
      lexical: "bounded_act",
      occupancy: "existing",
      userMessage: FR_CRASH,
      embedTexts: actEmbed
    });
    expect(actClass).toBe("bug_report");
  });

  it("does not promote OmniTool polish to bug_report", async () => {
    const actClass = await refineActClassSemantic({
      lexical: "bounded_act",
      occupancy: "existing",
      userMessage: POLISH,
      embedTexts: actEmbed
    });
    expect(actClass).toBe("bounded_act");
  });

  it("does not promote greenfield_build — occupancy/lexical own that class", async () => {
    const empty = await refineActClassSemantic({
      lexical: "bounded_act",
      occupancy: "empty",
      userMessage: FR_GREENFIELD,
      embedTexts: actEmbed
    });
    const existing = await refineActClassSemantic({
      lexical: "bounded_act",
      occupancy: "existing",
      userMessage: FR_GREENFIELD,
      embedTexts: actEmbed
    });
    expect(empty).toBe("bounded_act");
    expect(existing).toBe("bounded_act");
  });

  it("does not demote a high-precision lexical hit", async () => {
    const actClass = await refineActClassSemantic({
      lexical: "until_done",
      occupancy: "existing",
      userMessage: POLISH,
      embedTexts: actEmbed
    });
    expect(actClass).toBe("until_done");
  });

  it("leaves lexical unchanged when embeddings are missing", async () => {
    const actClass = await refineActClassSemantic({
      lexical: "bounded_act",
      occupancy: "existing",
      userMessage: FR_UNTIL_DONE
    });
    expect(actClass).toBe("bounded_act");
  });
});

describe("applyGoalPin", () => {
  it("pins until_done on an existing-tree act", () => {
    expect(applyGoalPin("bounded_act", true)).toEqual({
      actClass: "until_done",
      untilDonePinned: true
    });
    expect(applyGoalPin("ask", true)).toEqual({
      actClass: "until_done",
      untilDonePinned: true
    });
  });

  it("keeps greenfield_build and still pins", () => {
    expect(applyGoalPin("greenfield_build", true)).toEqual({
      actClass: "greenfield_build",
      untilDonePinned: true
    });
  });

  it("is a no-op when the pin is off", () => {
    expect(applyGoalPin("bounded_act", false)).toEqual({
      actClass: "bounded_act",
      untilDonePinned: false
    });
    expect(applyGoalPin("until_done", false)).toEqual({
      actClass: "until_done",
      untilDonePinned: true
    });
  });
});

describe("sniff overlays on a lexical miss", () => {
  it("promotes a French investigate request", async () => {
    const goal = await refineInvestigateGoal({
      lexical: "change",
      userMessage: "Liste-moi les problèmes, sans rien modifier s'il te plaît",
      embedTexts: embed
    });
    expect(goal).toBe("investigate");
  });

  it("promotes a French file-acquisition request", async () => {
    const hit = await refineFileAcquisitionIntent({
      lexical: false,
      userMessage: "Télécharge l'archive zip et extraie-la dans le projet maintenant",
      embedTexts: embed
    });
    expect(hit).toBe(true);
  });

  it("does not promote OmniTool polish as acquisition or investigate", async () => {
    const investigate = await refineInvestigateGoal({
      lexical: "change",
      userMessage: "please use the impeccable skill to refine and fix and enhance the design",
      embedTexts: embed
    });
    const acquisition = await refineFileAcquisitionIntent({
      lexical: false,
      userMessage: "please use the impeccable skill to refine and fix and enhance the design",
      embedTexts: embed
    });
    expect(investigate).toBe("change");
    expect(acquisition).toBe(false);
  });
});

describe("web intent view", () => {
  const collection = new Set(SNIFF_VIEW_EXAMPLES.collection.map((example) => example.text));
  const research = new Set(SNIFF_VIEW_EXAMPLES.research.map((example) => example.text));
  const webEmbed = (queries: Record<string, number[]>) => {
    const documents: string[] = [];
    const embedTexts: ContrastiveEmbedFn = async (texts, kind) =>
      texts.map((text) => {
        if (kind === "query") return queries[text] ?? [0, 0, 1];
        documents.push(text);
        if (collection.has(text)) return [1, 0, 0];
        if (research.has(text)) return [0, 1, 0];
        return [0, 0, 1];
      });
    return { embedTexts, documents };
  };
  const BOTH = "Gather the opening hours of these bakeries and compare them";
  const RESEARCH = "What does the newest literature say about sleep and memory";
  const ADDRESS = "Was steht auf https://example.org/preise zu den Preisen";
  const queries = {
    [BOTH]: [1, 1, 0],
    [`${BOTH}: https://example.org/bakeries`]: [1, 1, 0],
    [RESEARCH]: [0, 1, 0],
    [ADDRESS]: [0, 1, 0]
  };

  it("admits a collection only with a web address in the brief", async () => {
    const { embedTexts } = webEmbed(queries);
    // Collection-shaped but no address: research, which only hints.
    await expect(resolveWebIntentSemantic({ userMessage: BOTH, embedTexts })).resolves.toBe(
      "research"
    );
    await expect(
      resolveWebIntentSemantic({ userMessage: `${BOTH}: https://example.org/bakeries`, embedTexts })
    ).resolves.toBe("collection");
  });

  it("answers research, none and the address shortcut as before", async () => {
    const { embedTexts, documents } = webEmbed(queries);
    await expect(resolveWebIntentSemantic({ userMessage: RESEARCH, embedTexts })).resolves.toBe(
      "research"
    );
    await expect(
      resolveWebIntentSemantic({ userMessage: "Rename the helper in the utils file", embedTexts })
    ).resolves.toBe("none");

    const fresh = webEmbed(queries);
    await expect(
      resolveWebIntentSemantic({ userMessage: ADDRESS, embedTexts: fresh.embedTexts })
    ).resolves.toBe("research");
    // A pasted address is research by structure: the research prototypes are never embedded.
    expect(fresh.documents.some((text) => research.has(text))).toBe(false);
    expect(documents.some((text) => research.has(text))).toBe(true);
  });
});
