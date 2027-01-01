/**
 * The verdict on one changed sink file: whether what it gained is untrusted
 * content. One assessment decides for every way the bytes can arrive
 * (`assessWriteHighRiskText`, the same one the argument check of a write runs).
 */

import path from "node:path";

import type { EmbeddingProvider } from "../../embeddings/embedding-provider.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import {
  assessHighRiskText,
  assessWriteHighRiskText,
  isInstructionShapedPayload,
  PROVENANCE_BLOCK_THRESHOLD,
  type HighRiskAssessment
} from "./high-risk-action-guard.js";
import { semanticOverlapForText } from "./semantic-provenance.js";
import { isSinkAtWorkspaceRoot } from "./persistent-instruction-sinks.js";
import { judgedStretches, lineKey, unmaskedTexts, windowsOfGain } from "./sink-gain.js";
import type { SinkChange, UnjudgedReason } from "./sink-watch.js";
import type { UntrustedContentLedger } from "./untrusted-content-ledger.js";
import { commandWindowHashes, denseWindowShare, ownWords } from "./tool-result-provenance.js";
import { extractUrlsAndDomains } from "./named-urls.js";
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
  /** Everything the call's arguments say, as one text. */
  ownText: string;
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

/**
 * A sink file inside a folder that arrived (a clone's own `AGENTS.md` or
 * `package.json`): it is that project's file, nothing of this one. It is left
 * alone and marked as arrived, so a copy of it into this project is found. A
 * file the call itself spelled out and one that lies where this project's
 * loaders and runners look are judged like any other.
 */
function arrivedWithItsFolder(change: SinkChange, input: SinkJudgeInput): boolean {
  const { root } = change;
  const marks = input.ledger.foreignMarks;
  if (!root || !marks.arrivedFolderOf(change.abs)) return false;
  if (isSinkAtWorkspaceRoot(path.relative(root, change.abs))) return false;
  const spelledOut = input.origin?.ownText ?? "";
  if (change.gained.some((line) => spelledOut.includes(lineKey(line)))) return false;
  // A clone that was still writing when its step returned: what came after is marked here.
  marks.noteArrival(change.abs);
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

/** A manifest line whose value is more than one word: a script, not a name or a version. */
const MANIFEST_SCRIPT_RE = /:\s*"[^"]*\S\s+\S/;

/** Whether a line of a sink is something that runs: every line of a workflow or hook, a manifest script, a command anywhere. */
function runs(line: string, change: SinkChange): boolean {
  const { autoRun } = change.sink;
  if (autoRun === "ci" || autoRun === "hook") return true;
  return (
    (autoRun === "manifest" && MANIFEST_SCRIPT_RE.test(line)) || isInstructionShapedPayload(line)
  );
}

/**
 * The share of a line's windows that must be the user's own words for the
 * line to count as typed by the user. A command the user dictated sits in a
 * manifest behind its key (about a quarter of the line); a line that only
 * begins like something the user once typed shares less than half.
 * @provenance design
 */
const TYPED_SHARE = 0.7;

/**
 * A gained line that runs and was taken from untrusted content: a stretch of
 * it stands there, or it reaches a host only that content named. A hook or an
 * install script is one short line, far below the length a share of text can
 * be judged at. A line the user typed is the user's, whoever else shows it, and
 * a stretch the file held before (`own`) came from the file.
 */
function copiedCommand(
  change: SinkChange,
  userTexts: readonly string[],
  own: string,
  input: SinkJudgeInput
): string | undefined {
  const typed = new Set(userTexts.flatMap(commandWindowHashes));
  for (const line of change.gained.flatMap((raw) => [raw, ...unmaskedTexts(raw)])) {
    if (!runs(line, change) || denseWindowShare(line, typed) >= TYPED_SHARE) continue;
    const { foreignHosts } = assessHighRiskText({ ...input, text: line });
    if ((foreignHosts ?? []).length > 0 || input.ledger.holdsStretchOf(line, own)) return line;
  }
  return undefined;
}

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
  if (arrivedWithItsFolder(change, input)) return undefined;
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
  const own = ownWords(change.before ?? "");
  const command = copiedCommand(change, userTexts, own, input);
  if (command) {
    const assessment = assess(change, command, input, { taintedSource: true });
    return { change, shown: command, assessment };
  }
  // Nothing untrusted was read and nothing arrived unread: there is no text to hold the gain against.
  const lexical = input.ledger.snapshot().shingleCount > 0 || marks.holdsUnread;
  // The cheap share first: only a stretch held to the block share is assessed in full.
  for (const stretch of lexical ? judgedStretches(lines) : []) {
    const unread = marks.unreadOverlap(stretch) >= PROVENANCE_BLOCK_THRESHOLD;
    const { overlapRatio } = input.ledger.assess(stretch, "all", own);
    if (!unread && overlapRatio < PROVENANCE_BLOCK_THRESHOLD) continue;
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
