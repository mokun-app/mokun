/** Thin structural recipe for a shallow verify call: sniff the page's own scripts, merge phase-safely. */

import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  buildBehavioralRecipe,
  pickBehavioralRecipeFromSnippet,
  type BehavioralVerifyRecipe
} from "../../agent/behavioral-verify-recipes.js";
import {
  mergeBehavioralVerifyRecipe,
  shouldMergeBehavioralRecipe,
  type MergedAssertMeta
} from "../../agent/behavioral-verify-merge.js";
import { detectHtmlEntry } from "../workspace/workspace-static-serve.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type {
  BrowserVerifyClick,
  BrowserVerifyEvaluate,
  BrowserVerifyKeyboardAction
} from "./types.js";

/** The interaction plan of one verify call. */
export interface VerifyPlan {
  evaluate: BrowserVerifyEvaluate[];
  clicks: BrowserVerifyClick[];
  keyboard: BrowserVerifyKeyboardAction[];
  postClickEvaluate: BrowserVerifyEvaluate[];
  waitAfterLoadMs: number | undefined;
}

/** What the recipe merge added, for the report. */
export interface RecipeMergeReport {
  autoMergedAsserts: MergedAssertMeta[];
  autoMergedInteractions: string[];
  recipeMerged: boolean;
}

async function sniffLocalRecipe(
  workspaceRoot: string,
  htmlPath?: string
): Promise<BehavioralVerifyRecipe | null> {
  const entry = await detectHtmlEntry(workspaceRoot, htmlPath);
  if (!entry) return null;
  const { listHtmlLinkedScripts } = await import("../vanilla-web-project.js");
  const linked = await listHtmlLinkedScripts(workspaceRoot, entry.htmlPath);
  const relPaths = [entry.htmlPath, ...(linked?.scripts ?? [])];
  let snippet = "";
  for (const rel of relPaths.slice(0, 16)) {
    try {
      snippet += `\n${await readFile(path.join(workspaceRoot, rel), "utf8")}`;
    } catch (error) {
      noteSuppressedError("verify-recipe.sniffLocalRecipe", error, "probe");
    }
  }
  if (!snippet.trim()) return null;
  const includePrimaryClick =
    /<button\b|role=["']button["']|\bclass=["'][^"']*\bbtn\b|type=["'](?:button|submit)["']/i.test(
      snippet
    );
  return buildBehavioralRecipe(pickBehavioralRecipeFromSnippet(snippet), {
    includePrimaryClick
  });
}

/**
 * Phase-safe shallow merge — never merge solely because keyboard is empty when
 * clicks+evaluate already specify the interaction under test. The plan is
 * returned unchanged when it is already deep or the page offers no recipe.
 */
export async function mergeAutoRecipe(
  workspaceRoot: string,
  htmlPath: string | undefined,
  plan: VerifyPlan
): Promise<{ plan: VerifyPlan } & RecipeMergeReport> {
  const unchanged = {
    plan,
    autoMergedAsserts: [] as MergedAssertMeta[],
    autoMergedInteractions: [] as string[],
    recipeMerged: false
  };
  if (!shouldMergeBehavioralRecipe(plan)) return unchanged;
  const recipe = await sniffLocalRecipe(workspaceRoot, htmlPath);
  if (!recipe) return unchanged;
  const merged = mergeBehavioralVerifyRecipe(plan, recipe);
  return {
    plan: {
      evaluate: merged.evaluate,
      clicks: merged.clicks,
      keyboard: merged.keyboard,
      postClickEvaluate: merged.postClickEvaluate,
      waitAfterLoadMs:
        plan.waitAfterLoadMs === undefined && merged.waitAfterLoadMs !== undefined
          ? merged.waitAfterLoadMs
          : plan.waitAfterLoadMs
    },
    autoMergedAsserts: merged.autoMergedAsserts,
    autoMergedInteractions: merged.autoMergedInteractions,
    recipeMerged: merged.merged
  };
}
