import { WEB_DIGEST_NOT_RELEVANT } from "../../web/web-digest.js";
import {
  selectGoalPassages,
  semanticPassageScores,
  type SemanticPassageScores
} from "../../web/web-passage-select.js";
import { scaleToolBudget } from "../../../utils/tool-call-context.js";
import { latinEquivalentLength } from "../../../utils/text-segmentation.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { appendWebResearchNotes, RESEARCH_NOTES_REL } from "../../web/web-research-ledger.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { progressHostLabel, reportToolProgress } from "../../../display-catalog/tool-progress.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import { absolutizeMarkdownUrls } from "../../../utils/html-to-markdown.js";
import { readablePageMarkdown } from "../../web/web-page-links.js";

/**
 * Model-facing page budgets in Latin-character equivalents, sized for the
 * default window and scaled to the live one at use. The digest reads the
 * goal's passages, not the page head; a page judged irrelevant still shows a
 * glimpse, so the reader can overrule the verdict.
 */
const DIGEST_INPUT_BASE_CHARS = 14_000; // @provenance derived base at the default window; scaleToolBudget scales it to the live one
const WEB_FETCH_RESULT_BASE_CHARS = 6_000; // @provenance derived base at the default window; scaleToolBudget scales it to the live one
/**
 * Latin-character equivalents; the most a page read returns when its passages were ranked by the lexical
 * and the embedding score together, however large the window. On the 168-page pack (answer sentence plus
 * answer-in-first-paragraph, tune | held-out, 252 cases) the fused ranking at 8_000 keeps 124 | 119 where
 * lexical alone keeps 108 | 112 at 6_000 and 125 | 124 at 14_000; at 4_500 it keeps 111 | 105, below the
 * lexical 6_000 held-out, so the default-window budget stays at 6_000 and only the window scale is capped.
 * @provenance calibrated
 */
const WEB_FETCH_FUSED_MAX_CHARS = 8_000;
/**
 * Latin-character equivalents; the most a page read returns when only the lexical ranking ran (no embedder,
 * or the embedding missed its deadline), however large the window. On the same pack lexical alone keeps
 * 125 | 124 of 252 at 14_000 against a ceiling of 126 | 126, so a larger window scale (up to x4, 24_000 at
 * the default budget) buys nothing but history.
 * @provenance calibrated
 */
const WEB_FETCH_LEXICAL_MAX_CHARS = 14_000;
const NOT_RELEVANT_PREVIEW_BASE_CHARS = 800; // @provenance derived base at the default window; scaleToolBudget scales it to the live one

/**
 * How a page's excerpt was obtained. `not_relevant` = the digester read the
 * goal's passages and found nothing for it; such a page is not a source.
 */
export type WebPageRelevance = "digest" | "raw" | "not_relevant";

export interface ProcessedWebPage {
  excerpt: string;
  relevance: WebPageRelevance;
}

/**
 * The ledger file a page read appends to, or null when the read keeps none. A
 * chat's session folder is the harness's own, so every read is kept there; a
 * project is the user's tree, so a read writes into it only where the call
 * names the file (`notes_path`).
 */
export function researchLedgerPath(
  deps: Pick<WebToolHandlerDeps, "researchNotesPath" | "deliverableScope">
): string | null {
  const named = typeof deps.researchNotesPath === "string" ? deps.researchNotesPath.trim() : "";
  if (named) return named;
  return deps.deliverableScope ? RESEARCH_NOTES_REL : null;
}

function rawExcerpt(
  content: string,
  goal: string,
  maxChars: number,
  archived: boolean,
  semantic: SemanticPassageScores | null
): string {
  if (latinEquivalentLength(content) <= maxChars) return content;
  const selected = selectGoalPassages(content, goal, maxChars, semantic);
  const rest = archived
    ? "full page in the research notes archive"
    : "a narrower `goal` reads other passages";
  return `${selected}\n\n[… showing ${selected.length.toLocaleString()} of ${content.length.toLocaleString()} chars, passages chosen for the goal; ${rest}]`;
}

/**
 * The one reading step of the web stack: goal-directed digest (or passage
 * selection without a digester) plus the research-notes ledger entry.
 */
export async function processWebFetchPage(
  content: string,
  url: string,
  goal: string,
  deps: WebToolHandlerDeps
): Promise<ProcessedWebPage> {
  // The archive keeps every link, made absolute; the reading drops link targets and menu lines.
  const fullPage = absolutizeMarkdownUrls(content, url);
  content = readablePageMarkdown(content, url);

  let excerpt: string | null = null;
  let relevance: WebPageRelevance = "raw";
  // Digesting is an extra local-model completion. A page that fits the
  // returned excerpt budget is returned raw — faster and just as useful; only
  // a page that would otherwise be cut is worth the call.
  const lexicalChars = Math.min(
    scaleToolBudget(WEB_FETCH_RESULT_BASE_CHARS),
    WEB_FETCH_LEXICAL_MAX_CHARS
  );
  const pageSize = latinEquivalentLength(content);
  // Ranked by the embedding too, a page read keeps its answer in fewer chars; without the scores
  // (no embedder, cold or slow model) the lexical ranking reads at its own, larger budget.
  const fusedChars = Math.min(lexicalChars, WEB_FETCH_FUSED_MAX_CHARS);
  const semantic =
    deps.passageEmbedder && pageSize > fusedChars
      ? await semanticPassageScores(content, goal, deps.passageEmbedder)
      : null;
  const resultChars = semantic ? fusedChars : lexicalChars;
  // Ranked by both scores, the excerpt is the read; the digest call is for pages the embedding could not rank.
  if (deps.summarizeWebContent && !semantic && pageSize > lexicalChars) {
    reportToolProgress({
      activity: phrase("progress.summarizing", { host: progressHostLabel(url) })
    });
    const digest = await deps.summarizeWebContent(
      selectGoalPassages(content, goal, scaleToolBudget(DIGEST_INPUT_BASE_CHARS), semantic),
      goal,
      url
    );
    if (digest === WEB_DIGEST_NOT_RELEVANT) {
      relevance = "not_relevant";
      excerpt = `[not relevant to goal: ${goal}]\n${selectGoalPassages(content, goal, scaleToolBudget(NOT_RELEVANT_PREVIEW_BASE_CHARS), semantic)}`;
    } else if (digest) {
      relevance = "digest";
      excerpt = `[digest of page, goal: ${goal}]\n${digest}`;
    }
  }
  const notesPath = researchLedgerPath(deps);
  excerpt ??= rawExcerpt(content, goal, resultChars, notesPath !== null, semantic);
  if (notesPath === null) return { excerpt, relevance };

  try {
    const ledgerArgs = {
      workspaceRoot: deps.workspaceRoot,
      url,
      goal,
      excerpt,
      notesPath,
      ...(deps.checkpointManager ? { checkpointManager: deps.checkpointManager } : {})
    };
    if (relevance !== "not_relevant" && pageSize > latinEquivalentLength(excerpt) + 200) {
      await appendWebResearchNotes({ ...ledgerArgs, rawContent: fullPage });
    } else {
      await appendWebResearchNotes(ledgerArgs);
    }
  } catch (error) {
    // Research persistence is best-effort — never fail the fetch, but never leave an archive claim standing that is not true.
    noteSuppressedError("web-fetch-digest.processWebFetchPage", error, "best-effort");
    excerpt += `\n\n[research notes not written (${unknownErrorMessage(error)}): no full-page archive exists for this page]`;
  }

  return { excerpt, relevance };
}
