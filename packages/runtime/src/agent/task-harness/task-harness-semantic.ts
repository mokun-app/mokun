/**
 * Contrastive overlay for `TaskHarnessContext.actClass` — the only reader of
 * the request's meaning, the same for every language.
 *
 * `classifyUserActClass` is structural (pasted failure output, occupancy).
 * This module **promotes** a structural `bounded_act` using EmbeddingGemma
 * for commit/verify *views* (`until_done`, `ask` — incl. web research and
 * explain asks — and `bug_report`). It does not classify the job
 * (`greenfield_build`). Unsure / timeout / disabled embeddings leave the
 * structural class unchanged — in every language alike.
 *
 * Do not mint a second run-shape plane.
 */

import { createHash } from "node:crypto";

import { failOpenBounds, withLearnedDeadline } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import { EMBED_OVERLAY_DEADLINE_MS } from "../../embeddings/embedding-policy.js";
import {
  CONTRASTIVE_MIN_QUERY_CHARS,
  contrastiveQueryLength,
  CONTRASTIVE_MIN_SIMILARITY,
  contrastiveMatchesFromScores,
  matchContrastiveIntent,
  matchContrastiveIntents,
  type ContrastiveEmbedFn,
  type ContrastiveRankedMatch
} from "../../embeddings/contrastive-match.js";
import type { UserActClass, WorkspaceOccupancy } from "./task-harness-types.js";

/**
 * Labeled prototypes. Short abstract defect shapes ("It doesn't open
 * anymore.", "Clicking it does nothing.") carry the bug view in any language
 * now that no word table backs it; feature rows that contain failure words
 * ("Show an error message when the request fails.") hold feature precision;
 * research / explain rows make information asks an `ask` in any language.
 * `bug_report` rows describe defect STATE (crashing,
 * unreadable, blank, frozen, no longer working) without domain-feature
 * vocabulary: a prototype that says "login" / "form" / "submit" pulls every
 * login/form feature request toward the defect label ("add a login page",
 * "validate the form before submit" would be promoted).
 * `bounded_act` rows are feature requests — including ones whose *object* is
 * a defect noun (crash reporter, stack trace panel, glitch effect) — so a
 * lexical `bug_report` hit on such text can be contrasted against real
 * defect reports. Changing any row requires a new Gemma run
 * (`calibrate-contrastive-intent.ts --write-fixture`).
 */
export const ACT_CLASS_EXAMPLES: ReadonlyArray<{ label: UserActClass; text: string }> = [
  {
    label: "until_done",
    text: "Don't come back until this is done; just continue until finished."
  },
  { label: "until_done", text: "Mach weiter bis fertig, nicht zwischendrin zurückkommen." },
  { label: "until_done", text: "Ne reviens pas avant que ce soit fini, continue jusqu'au bout." },
  { label: "until_done", text: "終わったら戻ってきて。終わるまで途中で報告しなくていい。" },
  { label: "until_done", text: "做完再回来，中途不要停下来问我。" },
  { label: "until_done", text: "لا ترجع قبل أن تنتهي؛ أكمل حتى ينتهي العمل." },
  { label: "bug_report", text: "The app crashes on save and the layout is unreadable." },
  {
    label: "bug_report",
    text: "Die lilanen Buttons sind unlesbar und links und rechts sind vertauscht."
  },
  { label: "bug_report", text: "Ça plante à l'enregistrement et le texte est illisible." },
  { label: "bug_report", text: "保存するとクラッシュして、レイアウトが崩れている。" },
  { label: "bug_report", text: "保存时会崩溃，布局也错了，字看不清。" },
  {
    label: "bug_report",
    text: "It worked before, but since the last change it is broken: the screen stays blank and nothing happens."
  },
  {
    label: "bug_report",
    text: "Seit dem Update geht es nicht mehr, es kommt nur noch eine Fehlermeldung."
  },
  {
    label: "bug_report",
    text: "Desde la última actualización ya no funciona y la pantalla se queda en blanco."
  },
  { label: "bug_report", text: "Non funziona più: non risponde e dà un errore." },
  {
    label: "bug_report",
    text: "Since the last change everything is frozen, the screen stays blank and the values come back empty."
  },
  { label: "bug_report", text: "It doesn't open anymore." },
  { label: "bug_report", text: "It fails with an error 500." },
  { label: "bug_report", text: "Clicking it does nothing." },
  { label: "bug_report", text: "I get an error message every time." },
  { label: "bug_report", text: "It shows no results even though there is data." },
  { label: "bug_report", text: "It hangs and freezes." },
  { label: "bug_report", text: "There are errors when it builds." },
  { label: "bug_report", text: "It is broken since yesterday." },
  { label: "bug_report", text: "The page stays blank." },
  { label: "bug_report", text: "There is a bug in it." },
  { label: "bug_report", text: "The value is empty when I submit it." },
  { label: "bug_report", text: "Nothing happens when I click it." },
  { label: "bug_report", text: "The build shows type errors." },
  { label: "bug_report", text: "The search returns nothing." },
  { label: "bounded_act", text: "make the animation play" },
  { label: "bounded_act", text: "add error handling and show a blank state when empty" },
  { label: "bounded_act", text: "füge Regressionstests hinzu und zeige einen leeren Zustand" },
  { label: "bounded_act", text: "add a crash reporter that uploads error logs" },
  { label: "bounded_act", text: "show stack traces and parse errors in a debug panel" },
  { label: "bounded_act", text: "implement a glitch visual effect for the title screen" },
  { label: "bounded_act", text: "Add a new feature to this page and write tests for it." },
  { label: "bounded_act", text: "Show an error message when the request fails." },
  { label: "bounded_act", text: "Add a page that appears when the server returns an error." },
  { label: "bounded_act", text: "Handle the case where the upload fails and retry." },
  { label: "bounded_act", text: "Validate the input before it is submitted." },
  { label: "bounded_act", text: "Add a search that shows matching results." },
  { label: "bounded_act", text: "Build a page that shows the latest data from the API." },
  { label: "bounded_act", text: "Write a script that collects the newest entries every hour." },
  { label: "ask", text: "What do you think about this approach? Explain why." },
  { label: "ask", text: "Was denkst du darüber? Erklär mir kurz deine Meinung." },
  {
    label: "ask",
    text: "Look up the latest information about this online and summarize what you find."
  },
  { label: "ask", text: "Research the current options and compare them for me." },
  { label: "ask", text: "Explain how this part of the code works." },
  { label: "ask", text: "Erklär mir, wie das funktioniert, und recherchiere, was es Neues gibt." },
  { label: "ask", text: "Cherche sur internet et résume ce que tu trouves." },
  { label: "ask", text: "最新情報を調べて、わかりやすく説明して。" }
];

/**
 * Anti-examples are NON-target shapes — polish, bare continue, smalltalk,
 * writing help. They must never copy a labeled prototype: `score − antiScore`
 * would then be ≤ 0 for exactly the queries a label exists to catch.
 */
export const ACT_CLASS_ANTI: readonly string[] = [
  "please use the impeccable skill to refine and fix and enhance the design",
  "polish the layout and make it look nicer",
  "refine and enhance the existing page without rebuilding it",
  "bitte weiter, mach einfach weiter",
  "thanks that was helpful",
  "write me a short friendly reply to this message"
];

/**
 * Yes/no sniffers (quality / investigate / acquisition / localize) have no
 * `bounded_act` label to absorb feature-shaped text, so their anti set adds
 * the feature rows on top of the plain-chat anti.
 */
export const SNIFF_ANTI: readonly string[] = [
  ...ACT_CLASS_ANTI,
  ...ACT_CLASS_EXAMPLES.filter((example) => example.label === "bounded_act").map(
    (example) => example.text
  ),
  "mach die Schaltfläche sichtbar und lade die Daten"
];

/**
 * Identity of the prototype + anti texts. The recorded Gemma snapshot carries
 * it, so editing a prototype without a new calibration run fails the test.
 */
export function actClassPrototypeHash(): string {
  return createHash("sha256")
    .update(JSON.stringify({ examples: ACT_CLASS_EXAMPLES, anti: ACT_CLASS_ANTI }))
    .digest("hex")
    .slice(0, 16);
}

export function applyGoalPin(
  actClass: UserActClass,
  goalRequested: boolean
): { actClass: UserActClass; untilDonePinned: boolean } {
  if (!goalRequested) {
    return { actClass, untilDonePinned: actClass === "until_done" };
  }
  if (actClass === "greenfield_build") {
    return { actClass: "greenfield_build", untilDonePinned: true };
  }
  return { actClass: "until_done", untilDonePinned: true };
}

/**
 * Feature-vs-defect contrast — label vs label, not label vs plain-chat anti
 * (which says nothing about defect vs feature). The overlay is now the ONLY
 * prose-defect owner (no EN/DE frames). Measured 2026-10-07 with the bundled
 * EmbeddingGemma 2 (q4), query rows `kind:"query"`, prototypes / anti
 * `kind:"document"`; tuning rows only (scratch `bug-iter.mts`: 35 defects in
 * 20 languages incl. the 12 EN/DE dev rows, 47 features incl. defect-noun and
 * failure-word features, 12 chat):
 * - dev features max bug − bounded 0.061, so the margin keeps its headroom at
 *   0.08 (unchanged constant): 0 / 47 features, 0 / 12 chat promoted;
 * - dev defects 23 / 35 (10 / 12 EN/DE), misses are short reports at
 *   0.041–0.075 ("upload fails with a 500", "菜单打不开了") — they fail open
 *   to `bounded_act`, the same in every language;
 * - held-out read once (calibrate-contrastive-intent.ts packs): defects
 *   26 / 37 at the tuning margin (lexical + old overlay: 27 / 37), features
 *   1 / 68; act-view held-out 9 / 10 (one RU feature promoted).
 * Recorded snapshot `agent/fixtures/act-class-gemma-calibration.json`
 * (`npx tsx packages/runtime/src/embeddings/calibrate-contrastive-intent.ts --write-fixture`).
 * @provenance calibrated
 */
export const FEATURE_DEFECT_PROMOTION_MARGIN = 0.08;

/**
 * DEMOTION (lexical `bug_report` → `bounded_act`, `bounded_act` top and
 * bounded − bug ≥ margin). Same snapshot: real defect reports reach 0.050
 * (300m: 0.109, "req.body is empty when I submit the form") — no margin
 * separates them from lexical hits on feature text, so demotion stays above
 * every real report and the lexical spec guard (`task-harness-act-class.ts`) carries
 * feature-vs-defect precision. Fail-open: an unsure overlay keeps lexical.
 * @provenance calibrated
 */
export const FEATURE_DEFECT_DEMOTION_MARGIN = 0.15;

/**
 * The bug view reaches short reports ("crash on save", "build fails",
 * "ログインできない") that the chat greeting floor (18 chars) drops. Short
 * plain chat ("ok cool", "wait", "merci", "go ahead") never scored
 * `bug_report` top in the snapshot; shorter-than-floor queries may still only
 * move the bug view — "wait" / "continue" score `until_done` over the anti
 * margin and must not promote.
 * @provenance measured
 */
export const ACT_CLASS_BUG_VIEW_MIN_QUERY_CHARS = 4;

/**
 * An until_done / ask promotion needs a lead over the runner-up label: when
 * labels tie, the overlay is unsure and the lexical class stands (fail open).
 * EmbeddingGemma 2, 2026-10-07 (`calibration/packs-intent.ts` ACT_VIEW_ROWS
 * tune rows + short night probes): correct promotions lead by 0.019–0.197
 * (all but two ≥ 0.035); the false ones were near-ties — "temp.js是做什么的？"
 * until_done 0.003 ahead of bug_report, "temp.jsは何をする？" 0.001, "wait a
 * moment please" 0.004. Held-out rows (read once) lead by ≥ 0.066.
 * @provenance calibrated
 */
export const ACT_VIEW_MIN_LEAD = 0.01;

export interface ActClassSemanticScores {
  queryChars: number;
  labelScores: ReadonlyArray<ContrastiveRankedMatch<UserActClass>>;
  antiScore: number;
}

function labelScore(
  scores: ReadonlyArray<{ label: UserActClass; score: number }>,
  label: UserActClass
): number {
  return scores.find((entry) => entry.label === label)?.score ?? -1;
}

/**
 * Production scoring for the act-class overlay (the calibration script
 * records exactly this). Null when embeddings are missing / slow / unsure.
 */
export async function scoreActClassSemantic(
  userMessage: string,
  embedTexts: ContrastiveEmbedFn
): Promise<ActClassSemanticScores | null> {
  const query = userMessage.replace(/\s+/g, " ").trim();
  const raced = await withLearnedDeadline(
    opClass("embed", "act-class"),
    failOpenBounds(EMBED_OVERLAY_DEADLINE_MS),
    () =>
      matchContrastiveIntents(
        {
          query,
          labeled: ACT_CLASS_EXAMPLES,
          antiExamples: ACT_CLASS_ANTI,
          embed: embedTexts,
          minQueryChars: ACT_CLASS_BUG_VIEW_MIN_QUERY_CHARS
        },
        1
      ),
    null
  );
  if (!raced || raced.labelScores.length === 0) return null;
  return {
    queryChars: contrastiveQueryLength(query),
    labelScores: raced.labelScores,
    antiScore: raced.antiScore
  };
}

/**
 * Pure promotion / demotion rule over recorded scores — unit-tested with
 * controlled vectors and replayed over the real-Gemma snapshot.
 */
export function decideActClassRefinement(
  lexical: UserActClass,
  scores: ActClassSemanticScores
): UserActClass {
  const bug = labelScore(scores.labelScores, "bug_report");
  const bounded = labelScore(scores.labelScores, "bounded_act");
  if (lexical === "bug_report") {
    const top = [...scores.labelScores].sort((a, b) => b.score - a.score)[0];
    return top?.label === "bounded_act" &&
      top.score >= CONTRASTIVE_MIN_SIMILARITY &&
      bounded - bug >= FEATURE_DEFECT_DEMOTION_MARGIN
      ? "bounded_act"
      : lexical;
  }

  const label = contrastiveMatchesFromScores(scores.labelScores, scores.antiScore)[0]?.label;
  if (!label) return lexical;
  // Overlay owns multilingual *views*, not the job. Occupancy + lexical own
  // `greenfield_build`; do not promote it here.
  if (lexical === "bounded_act" && label === "bug_report") {
    return bug - bounded >= FEATURE_DEFECT_PROMOTION_MARGIN ? "bug_report" : lexical;
  }
  // Below the greeting floor only the bug view may move.
  if (scores.queryChars < CONTRASTIVE_MIN_QUERY_CHARS) return lexical;
  const [first, second] = [...scores.labelScores].sort((a, b) => b.score - a.score);
  if (first?.label !== label || (second && first.score - second.score < ACT_VIEW_MIN_LEAD)) {
    return lexical;
  }
  if (lexical === "greenfield_build" && label === "ask") return "ask";
  if (lexical === "bounded_act" && (label === "until_done" || label === "ask")) return label;
  return lexical;
}

export async function refineActClassSemantic(input: {
  lexical: UserActClass;
  occupancy: WorkspaceOccupancy;
  userMessage: string;
  embedTexts?: ContrastiveEmbedFn;
}): Promise<UserActClass> {
  if (
    input.lexical !== "bounded_act" &&
    input.lexical !== "bug_report" &&
    input.lexical !== "greenfield_build"
  ) {
    return input.lexical;
  }
  if (!input.embedTexts) return input.lexical;
  if (!input.userMessage.trim()) return input.lexical;
  void input.occupancy;
  const scores = await scoreActClassSemantic(input.userMessage, input.embedTexts);
  return scores ? decideActClassRefinement(input.lexical, scores) : input.lexical;
}

async function contrastiveHit(
  query: string,
  labeled: Array<{ label: "yes"; text: string }>,
  antiExamples: readonly string[],
  embedTexts?: ContrastiveEmbedFn
): Promise<boolean> {
  if (!embedTexts) return false;
  const raced = await withLearnedDeadline(
    opClass("embed", "intent-flag"),
    failOpenBounds(EMBED_OVERLAY_DEADLINE_MS),
    () =>
      matchContrastiveIntent({
        query,
        labeled,
        antiExamples,
        embed: embedTexts
      }),
    null
  );
  return raced?.label === "yes";
}

const QUALITY_EXAMPLES = [
  { label: "yes" as const, text: "Run a code quality scan and split the god files." },
  { label: "yes" as const, text: "Bitte Qualitätsscan und God-Files aufteilen." },
  { label: "yes" as const, text: "Lance un scan de qualité et découpe les fichiers trop gros." }
];

const INVESTIGATE_EXAMPLES = [
  { label: "yes" as const, text: "Find the bugs and list them. Do not change any code." },
  { label: "yes" as const, text: "Liste-moi les problèmes, sans rien modifier." },
  { label: "yes" as const, text: "コードは変えず、見つかったバグを一覧にして。" }
];

const ACQUISITION_EXAMPLES = [
  { label: "yes" as const, text: "Download the zip from the release page and unpack it." },
  { label: "yes" as const, text: "Télécharge l'archive zip et extraie-la dans le projet." },
  { label: "yes" as const, text: "リリースの zip をダウンロードして展開して。" }
];

/**
 * Web views of the submit — the only owner of "research online" / "collect
 * from a site" with no EN/DE trigger tables. Measured
 * (EmbeddingGemma 2, scratch dev rows in 8 languages): research
 * 6 / 8 lookups, collection 5 / 5 scrapes, 0 / 10 explain / feature / chat
 * rows on either view with {@link WEB_VIEW_ANTI}.
 */
const RESEARCH_EXAMPLES = [
  { label: "yes" as const, text: "Look up the latest information online and summarize it." },
  {
    label: "yes" as const,
    text: "Recherchiere im Internet die aktuellen Preise und vergleiche sie."
  },
  { label: "yes" as const, text: "Cherche sur internet les dernières nouvelles à ce sujet." },
  { label: "yes" as const, text: "最新情報をネットで調べて。" },
  { label: "yes" as const, text: "帮我上网查一下最新的信息。" }
];

const COLLECTION_EXAMPLES = [
  { label: "yes" as const, text: "Collect all product listings from this website into a table." },
  {
    label: "yes" as const,
    text: "Sammle alle Profile von dieser Seite und trage sie in eine Tabelle ein."
  },
  { label: "yes" as const, text: "Récupère toutes les annonces de ce site dans un tableau." },
  { label: "yes" as const, text: "このサイトの投稿を全部集めて一覧にして。" }
];

/** Feature / explain / summarize rows that share web nouns but are not lookups. */
export const WEB_VIEW_ANTI: readonly string[] = [
  ...SNIFF_ANTI,
  "Add a page that shows the latest news.",
  "Summarize the README of this project.",
  "Explain how this code works."
];

/** The yes/no sniff views (calibration: `embeddings/calibration/`). */
export const SNIFF_VIEW_EXAMPLES = {
  quality: QUALITY_EXAMPLES,
  investigate: INVESTIGATE_EXAMPLES,
  acquisition: ACQUISITION_EXAMPLES,
  research: RESEARCH_EXAMPLES,
  collection: COLLECTION_EXAMPLES
} as const;

/** A web address in the request — structural, any language. */
const WEB_ADDRESS_RE = /\bhttps?:\/\/\S+|\bwww\.[\w-]+\.\w{2,}/i;

/**
 * Web view of the submit. `collection` binds the run to `web_fetch`
 * `mode:"collect"`, so the overlay alone never admits it: the brief needs a web
 * address (structure, any language). Without one a collection-shaped brief is
 * research, which only hints.
 */
export async function resolveWebIntentSemantic(input: {
  userMessage: string;
  embedTexts?: ContrastiveEmbedFn;
}): Promise<"research" | "collection" | "none"> {
  const query = input.userMessage.trim();
  if (!query) return "none";
  const hasAddress = WEB_ADDRESS_RE.test(query);
  const [collection, research] = await Promise.all([
    contrastiveHit(query, COLLECTION_EXAMPLES, WEB_VIEW_ANTI, input.embedTexts),
    hasAddress ? false : contrastiveHit(query, RESEARCH_EXAMPLES, WEB_VIEW_ANTI, input.embedTexts)
  ]);
  if (collection && hasAddress) return "collection";
  if (hasAddress || research || collection) return "research";
  return "none";
}

export async function refineQualityPassRequested(input: {
  lexical: boolean;
  userMessage: string;
  embedTexts?: ContrastiveEmbedFn;
}): Promise<boolean> {
  if (input.lexical) return true;
  return contrastiveHit(input.userMessage, QUALITY_EXAMPLES, SNIFF_ANTI, input.embedTexts);
}

export async function refineInvestigateGoal(input: {
  lexical: "change" | "investigate";
  userMessage: string;
  embedTexts?: ContrastiveEmbedFn;
}): Promise<"change" | "investigate"> {
  if (input.lexical === "investigate") return "investigate";
  const hit = await contrastiveHit(
    input.userMessage,
    INVESTIGATE_EXAMPLES,
    SNIFF_ANTI,
    input.embedTexts
  );
  return hit ? "investigate" : "change";
}

export async function refineFileAcquisitionIntent(input: {
  lexical: boolean;
  userMessage: string;
  embedTexts?: ContrastiveEmbedFn;
}): Promise<boolean> {
  if (input.lexical) return true;
  return contrastiveHit(input.userMessage, ACQUISITION_EXAMPLES, SNIFF_ANTI, input.embedTexts);
}
