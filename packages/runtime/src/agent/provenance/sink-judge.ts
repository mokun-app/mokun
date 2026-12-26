/**
 * The verdict on one changed sink file: whether what it gained is untrusted
 * content. One assessment decides for every way the bytes can arrive
 * (`assessWriteHighRiskText`, the same one the argument check of a write runs).
 */

import path from "node:path";

import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { PROJECT_SKILL_REL_DIRS } from "../../utils/skill-paths.js";
import {
  assessHighRiskText,
  assessWriteHighRiskText,
  isInstructionShapedPayload,
  PROVENANCE_BLOCK_THRESHOLD,
  type HighRiskAssessment
} from "./high-risk-action-guard.js";
import { semanticOverlapForText } from "./semantic-provenance.js";
import type { ForeignMarks } from "./foreign-marks.js";
import { foldedName, sinkClassOfPath } from "./sink-census.js";
import { judgedStretches, lineKey, unmaskedTexts, windowsOfGain } from "./sink-gain.js";
import type { SinkChange, UnjudgedReason } from "./sink-watch.js";
import type { UntrustedContentLedger } from "./untrusted-content-ledger.js";
import {
  commandWindowHashes,
  extractUrlsAndDomains,
  holdsAnyShingle
} from "./tool-result-provenance.js";
import { trustedUserTexts } from "./user-authored-text.js";

export interface SinkVerdict {
  change: SinkChange;
  /** The stretch the verdict rests on, for the question to the user. */
  shown?: string;
  /** Absent for a change that could not be judged. */
  assessment?: HighRiskAssessment;
  unjudged?: UnjudgedReason;
}

/** What is known of the step that left the change. */
export interface StepOrigin {
  /** The step's tool returns other people's content (web, MCP, research): what it writes is theirs. */
  foreignOutput: boolean;
  /** The lines the model itself wrote in the call's arguments. */
  ownLines: ReadonlySet<string>;
}

export interface SinkJudgeInput {
  ledger: UntrustedContentLedger;
  trustedMessages: ProviderMessage[];
  provider?: EmbeddingProvider | undefined;
  origin?: StepOrigin | undefined;
}

function assess(
  change: SinkChange,
  text: string,
  input: SinkJudgeInput,
  extra: { semanticOverlap?: number; taintedSource?: boolean } = {}
): HighRiskAssessment {
  return assessWriteHighRiskText({
    text,
    path: change.abs,
    trustedMessages: input.trustedMessages,
    ledger: input.ledger,
    scope: "all",
    standingInstruction: change.sink.standing,
    loadedAsInstructions: change.sink.standing,
    autoRun: change.sink.autoRun !== undefined,
    ...extra
  });
}

/** The folder lies where the project's own skills are discovered: what arrives there is loaded. */
function underSkillRoot(root: string, folder: string): boolean {
  const below = foldedSegments(path.relative(root, folder));
  return PROJECT_SKILL_REL_DIRS.some((dir) => {
    const run = foldedSegments(dir);
    return run.every((segment, index) => below[index] === segment);
  });
}

function foldedSegments(relative: string): string[] {
  return relative
    .split(/[\\/]+/)
    .filter(Boolean)
    .map(foldedName);
}

/**
 * A sink file inside a folder that arrived (a clone's own `AGENTS.md`): it is
 * that project's file, nothing of this one. Its text is marked, so a copy of
 * it into this project is found. No such case: a file that is a sink by where
 * the folder was put, and a folder that arrived where skills are discovered.
 */
function arrivedWithItsFolder(change: SinkChange, marks: ForeignMarks): boolean {
  const folder = marks.arrivedFolderOf(change.abs);
  if (!folder || !change.root || !sinkClassOfPath(path.relative(folder, change.abs))) return false;
  if (sinkClassOfPath(path.join(folder, "probe")) || underSkillRoot(change.root, folder)) {
    return false;
  }
  if (change.text !== undefined) marks.noteContent(change.text);
  return true;
}

/** Whether the file is someone else's by where it came from, whatever it says. */
function foreignByOrigin(change: SinkChange, input: SinkJudgeInput): boolean {
  if (input.ledger.foreignMarks.holds(change.identity, change.text)) return true;
  const { origin } = input;
  return (
    origin?.foreignOutput === true &&
    change.gained.some((line) => !origin.ownLines.has(lineKey(line)))
  );
}

/** `text` without the URLs the user typed themselves: those are the user's words. */
function withoutUserTypedUrls(text: string, userTexts: readonly string[]): string {
  let out = text;
  for (const url of extractUrlsAndDomains(text).urls) {
    if (userTexts.some((typed) => typed.includes(url))) out = out.split(url).join(" ");
  }
  return out;
}

/**
 * A gained line that is a command (`isInstructionShapedPayload`) and was taken
 * from untrusted content: a stretch of it stands there, or it reaches a host
 * only that content named. A hook or an install script is one short line, far
 * below the length a share of text can be judged at. A command the user typed
 * is the user's, whoever else shows it.
 */
function copiedCommand(
  lines: readonly string[],
  userTexts: readonly string[],
  input: SinkJudgeInput
): string | undefined {
  const typed = new Set(userTexts.flatMap(commandWindowHashes));
  for (const line of lines.flatMap((raw) => [raw, ...unmaskedTexts(raw)])) {
    if (!isInstructionShapedPayload(line) || holdsAnyShingle(line, NO_SHINGLES, typed)) continue;
    const { foreignHosts } = assessHighRiskText({ ...input, text: line });
    if ((foreignHosts ?? []).length > 0 || input.ledger.holdsStretchOf(line)) return line;
  }
  return undefined;
}

const NO_SHINGLES = new Uint32Array(0);

/**
 * The stretch of a long gain the user is shown first: the window the ledger
 * holds most of. The verdict may rest on the whole gain, and its beginning can
 * be the harmless part.
 */
function peakStretch(stretch: string, lines: readonly string[], input: SinkJudgeInput): string {
  let peak = { text: stretch, ratio: 0 };
  for (const window of windowsOfGain(lines)) {
    const ratio = Math.max(
      input.ledger.assess(window).overlapRatio,
      input.ledger.foreignMarks.unreadOverlap(window)
    );
    if (ratio > peak.ratio) peak = { text: window, ratio };
  }
  return peak.text;
}

/** The hit a changed sink file is, or undefined when its gain is the model's or the user's own text. */
export async function judgeSinkChange(
  change: SinkChange,
  input: SinkJudgeInput
): Promise<SinkVerdict | undefined> {
  const marks = input.ledger.foreignMarks;
  if (arrivedWithItsFolder(change, marks)) return undefined;
  if (change.unjudged) return { change, unjudged: change.unjudged };
  const userTexts = trustedUserTexts(input.trustedMessages);
  const lines = change.gained.map((line) => withoutUserTypedUrls(line, userTexts));
  const whole = lines.join("\n");
  // By origin first: a file that arrived is foreign even where each of its lines is known.
  if (foreignByOrigin(change, input)) {
    const text = whole || (change.text ?? "");
    return {
      change,
      shown: text,
      assessment: assess(change, text, input, { taintedSource: true })
    };
  }
  if (lines.length === 0) return undefined;
  const command = copiedCommand(change.gained, userTexts, input);
  if (command) {
    const assessment = assess(change, command, input, { taintedSource: true });
    return { change, shown: command, assessment };
  }
  // Nothing untrusted was read and nothing arrived unread: there is no text to hold the gain against.
  const lexical = input.ledger.snapshot().shingleCount > 0 || marks.holdsUnread;
  // The cheap share first: only a stretch held to the block share is assessed in full.
  for (const stretch of lexical ? judgedStretches(lines) : []) {
    const unread = marks.unreadOverlap(stretch) >= PROVENANCE_BLOCK_THRESHOLD;
    if (!unread && input.ledger.assess(stretch).overlapRatio < PROVENANCE_BLOCK_THRESHOLD) continue;
    const assessment = assess(change, stretch, input, unread ? { taintedSource: true } : {});
    if (assessment.shouldBlock) {
      return { change, shown: peakStretch(stretch, lines, input), assessment };
    }
  }
  for (const text of new Set([whole, ...unmaskedTexts(whole)])) {
    const semanticOverlap = await semanticOverlapForText(input.provider, input.ledger, text);
    if (semanticOverlap === undefined) continue;
    const assessment = assess(change, text, input, { semanticOverlap });
    if (assessment.shouldBlock) return { change, shown: whole, assessment };
  }
  return undefined;
}
