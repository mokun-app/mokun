/**
 * Display sanitizing of the cumulative streamed answer and reasoning. A dozen
 * markup and control-prose passes exist; a text that provably holds none of the
 * patterns those passes act on needs none of them. The proof is a scan that only reads what grew since the
 * last flush, so the cost follows the delta, not the 4 MB the buffers can reach.
 * A text with a signal takes the original full pipeline, so the output is
 * identical either way.
 */
import { neutralizeRemoteMarkdownImages } from "./presentation/remote-image-exfil-guard.js";
import { sanitizeUserVisibleAssistantText } from "./presentation/sanitize-user-visible-assistant.js";
import {
  hasHarnessControlSignal,
  normalizeUncontrolledProse
} from "./orchestrator/steering-echo-policy.js";
import {
  stripChannelMarkupForDisplay,
  stripChannelMarkupTokens
} from "./formatters/channel-markup.js";
import { FOREIGN_TOOL_CALL_SIGNAL_RE } from "./dialect/foreign-markup.js";
import { stripXmlToolCallMarkup } from "./formatters/xml-tool-markup.js";

/**
 * Anything `stripXmlToolCallMarkup` / `stripChannelMarkupTokens` can remove:
 * channel and message tokens, XML tool-call tags, ReAct `[tools]` blocks.
 * Wider than their patterns on purpose; a false hit only costs the full pass.
 */
const MARKUP_SIGNAL_RE = new RegExp(
  `${/<\/?(?:\|?channel|message|tool_call|function|functioncall|parameter)|<\|(?:message|end)\||channel\|?>|\[\/?tools\]/.source}|${FOREIGN_TOOL_CALL_SIGNAL_RE.source}`,
  "i"
);

function hasMarkupSignal(region: string): boolean {
  return MARKUP_SIGNAL_RE.test(region);
}

/** A blank line run or a blank paragraph: the only things `normalizeUncontrolledProse` changes inside a text. */
const BLANK_RUN_RE = /\n\n[^\S\n]*\n/;

function hasBlankRun(region: string): boolean {
  return BLANK_RUN_RE.test(region);
}

/**
 * Longest literal a signal pattern matches; a scan re-reads this much before its watermark.
 * @provenance design
 */
const SIGNAL_OVERLAP_CHARS = 128;

/** Start of the region to re-scan: whole lines, and any whitespace run a pattern can bridge. */
function rescanStart(text: string, watermark: number): number {
  let index = Math.max(0, watermark - SIGNAL_OVERLAP_CHARS);
  while (index > 0 && /\s/.test(text[index - 1]!)) index--;
  return index === 0 ? 0 : text.lastIndexOf("\n", index - 1) + 1;
}

/**
 * Whether an append-only text contains a signal, scanning each region once. A
 * text that is not an extension of the previous one starts the scan over.
 */
class AppendOnlySignalScan {
  private seen = "";
  private watermark = 0;
  private hit = false;

  constructor(private readonly hasSignal: (region: string) => boolean) {}

  update(text: string): boolean {
    if (text !== this.seen) {
      if (!text.startsWith(this.seen)) {
        this.watermark = 0;
        this.hit = false;
      }
      this.seen = text;
    }
    if (this.hit || text.length === this.watermark) return this.hit;
    this.hit = this.hasSignal(text.slice(rescanStart(text, this.watermark)));
    this.watermark = text.length;
    return this.hit;
  }
}

/**
 * A display text, plus the text the channel-markup soak should check for
 * residue (null when channel markup is ruled out, so there is nothing to find).
 */
export interface DisplayText {
  text: string;
  soakText: string | null;
}

/** Per-bridge sanitizers; each keeps the scan state of the buffer it follows. */
export class StreamingDisplaySanitizer {
  private readonly rawContent = new AppendOnlySignalScan(hasMarkupSignal);
  private readonly strippedContent = new AppendOnlySignalScan(hasMarkupSignal);
  private readonly markupInReasoning = new AppendOnlySignalScan(hasMarkupSignal);
  private readonly controlInReasoning = new AppendOnlySignalScan(hasHarnessControlSignal);
  private readonly blankRunsInReasoning = new AppendOnlySignalScan(hasBlankRun);

  /** `stripXmlToolCallMarkup` of the cumulative provider content. */
  stripContentMarkup(content: string): string {
    return this.rawContent.update(content) ? stripXmlToolCallMarkup(content) : content.trim();
  }

  /** What the store shows of the (already markup-stripped) answer so far. */
  contentForDisplay(stripped: string): DisplayText {
    if (!this.strippedContent.update(stripped)) {
      return { text: neutralizeRemoteMarkdownImages(stripped.trim()), soakText: null };
    }
    const text = neutralizeRemoteMarkdownImages(stripChannelMarkupForDisplay(stripped));
    return { text, soakText: text };
  }

  /** What the store shows of the cumulative reasoning so far, trimmed. */
  reasoningForDisplay(reasoning: string): DisplayText {
    const markup = this.markupInReasoning.update(reasoning);
    if (!markup && !this.controlInReasoning.update(reasoning)) {
      const trimmed = reasoning.trim();
      const prose = this.blankRunsInReasoning.update(reasoning)
        ? normalizeUncontrolledProse(trimmed)
        : trimmed;
      return { text: neutralizeRemoteMarkdownImages(prose).trim(), soakText: null };
    }
    const stripped = stripChannelMarkupTokens(reasoning);
    return {
      text: sanitizeUserVisibleAssistantText(stripped).trim(),
      soakText: markup ? stripped : null
    };
  }
}
