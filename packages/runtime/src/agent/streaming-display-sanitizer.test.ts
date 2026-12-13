import { describe, expect, it } from "vitest";

import {
  stripChannelMarkupForDisplay,
  stripChannelMarkupTokens
} from "./formatters/channel-markup.js";
import { hasChannelResidue } from "./formatters/channel-markup-soak.js";
import { stripXmlToolCallMarkup } from "./formatters/xml-tool-markup.js";
import {
  hasHarnessControlSignal,
  normalizeUncontrolledProse,
  stripHarnessControlProse
} from "./orchestrator/steering-echo-policy.js";
import {
  neutralizeRemoteMarkdownImages,
  sanitizeUserVisibleAssistantText
} from "./presentation/index.js";
import { StreamingDisplaySanitizer } from "./streaming-display-sanitizer.js";

const fullContentStrip = (content: string) => stripXmlToolCallMarkup(content);
const fullContentDisplay = (stripped: string) =>
  neutralizeRemoteMarkdownImages(stripChannelMarkupForDisplay(stripped));
const fullReasoningDisplay = (reasoning: string) =>
  sanitizeUserVisibleAssistantText(stripChannelMarkupTokens(reasoning)).trim();

/** Plain prose and code, the bulk of a stream. */
const PLAIN = [
  "I looked at the parser and it walks the token list once.",
  "The retry path keeps a counter per request, so a second failure is cheap to detect.",
  "Next I will compare the cache keys with the ones the writer produces.",
  "  indented continuation of the previous thought",
  "- first option\n- second option",
  "Numbers like 3 < 5 and arrays like a[0] stay as they are.",
  "```ts\nconst view = items.filter((x) => x < limit);\n\nreturn view[0];\n```",
  '<div class="card"><span>hello</span></div>',
  "see `inline <code>` here",
  "The user's request mentions a recent direction, nothing more.",
  "![chart](assets/chart.png)",
  "![ping](https://tracker.example/pixel.png?q=abc)",
  "[docs]: https://docs.example/start",
  "![logo][docs]"
];

/** Close to a signal without being one; they only cost the full pass. */
const NEAR_MISSES = [
  "warn: the build was slow",
  "Plain channel talk: the channel> character sequence in a sentence.",
  "tools [tool] list and <toolbar> tag"
];

/** Everything the sanitizers act on, plus near misses. */
const MARKUP = [
  '<tool_call>{"name":"read"}</tool_call>',
  "<tool_call>",
  "</tool_call>",
  "<function=read><parameter=path>src/a.ts</parameter></function>",
  "<functioncall>x</functioncall>",
  "<function=",
  "<|channel|>analysis<|message|>weighing options<|end|>",
  "<|channel|>final<|message|>The answer is 4.",
  "<channel>thought\nhidden",
  "<channel|>",
  "</channel>",
  "<message>",
  "[tools]\n---\naction: load_skill\n---\n[/tools]",
  "[tools]",
  "[/tools]"
];

const CONTROL = [
  "<system-reminder>\ninternal note\n</system-reminder>",
  '[REPAIR PACKET x]\n{"a":1}',
  "cx-0123456789abcdef",
  "<!--mokun-cx:abc-->",
  "mokun-cx:abc",
  "```\n<system-reminder>in code</system-reminder>\n```"
];

/** Harness-looking labels that are ordinary user content now. */
const LABELS = [
  "[AGENT MODE: implement]",
  "[AUTO VERIFY] keep going",
  "Corrections",
  "User request: make it faster",
  "warn: auto verify could not run",
  "[System: boot ok]",
  "[Blocked: waiting for design]",
  "Klicke auf [Refresh](#refresh)",
  "```ini\n[refresh]\ninterval = 5\n```"
];

const SEPARATORS = ["\n\n", "\n\n\n", "\n", " ", "\n\n  \n\n", "\r\n\r\n", ""];

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)]!;
}

function buildStream(
  seed: number,
  pool: readonly string[],
  separators: readonly string[] = SEPARATORS
): string {
  const random = rng(seed);
  const parts: string[] = [];
  const count = 4 + Math.floor(random() * 14);
  for (let i = 0; i < count; i++) parts.push(pick(random, pool), pick(random, separators));
  return parts.join("");
}

/** Cumulative prefixes at random cut points, like provider deltas of arbitrary size. */
function cumulativeSteps(seed: number, text: string): string[] {
  const random = rng(seed ^ 0x9e3779b9);
  const steps: string[] = [];
  for (let end = 0; end < text.length; ) {
    end = Math.min(text.length, end + 1 + Math.floor(random() * 40));
    steps.push(text.slice(0, end));
  }
  return steps;
}

function expectStreamEquivalent(text: string, seed: number): void {
  const sanitizer = new StreamingDisplaySanitizer();
  for (const cumulative of cumulativeSteps(seed, text)) {
    const stripped = sanitizer.stripContentMarkup(cumulative);
    expect(stripped).toBe(fullContentStrip(cumulative));
    const content = sanitizer.contentForDisplay(stripped);
    const expectedContent = fullContentDisplay(stripped);
    expect(content.text).toBe(expectedContent);
    if (content.soakText === null) expect(hasChannelResidue(expectedContent)).toBe(false);

    const reasoning = sanitizer.reasoningForDisplay(cumulative);
    expect(reasoning.text).toBe(fullReasoningDisplay(cumulative));
    if (reasoning.soakText === null) {
      expect(hasChannelResidue(stripChannelMarkupTokens(cumulative))).toBe(false);
    } else {
      expect(reasoning.soakText).toBe(stripChannelMarkupTokens(cumulative));
    }
  }
}

describe("StreamingDisplaySanitizer equivalence with the full pipelines", () => {
  it("matches at every step of prose, code and image streams, without the full pipelines", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const text = buildStream(seed, PLAIN);
      expectStreamEquivalent(text, seed);
      const sanitizer = new StreamingDisplaySanitizer();
      expect(sanitizer.reasoningForDisplay(text).soakText).toBeNull();
      expect(sanitizer.contentForDisplay(sanitizer.stripContentMarkup(text)).soakText).toBeNull();
    }
  });

  it("matches on streams with single blank lines only, which need no paragraph pass", () => {
    for (let seed = 400; seed <= 440; seed++) {
      const text = buildStream(seed, PLAIN, ["\n\n", "\n", " ", ""]);
      expectStreamEquivalent(text, seed);
    }
  });

  it("matches at every step once markup tokens arrive, split at any character", () => {
    for (let seed = 100; seed <= 160; seed++) {
      expectStreamEquivalent(buildStream(seed, [...PLAIN, ...NEAR_MISSES, ...MARKUP]), seed);
    }
  });

  it("matches at every step once harness control prose arrives, split at any character", () => {
    for (let seed = 200; seed <= 260; seed++) {
      expectStreamEquivalent(
        buildStream(seed, [...PLAIN, ...NEAR_MISSES, ...CONTROL, ...LABELS]),
        seed
      );
    }
  });

  it("matches on streams that mix everything", () => {
    for (let seed = 300; seed <= 340; seed++) {
      expectStreamEquivalent(
        buildStream(seed, [...PLAIN, ...NEAR_MISSES, ...MARKUP, ...CONTROL, ...LABELS]),
        seed
      );
    }
  });

  it("recovers when the text is not an extension of the previous one", () => {
    const sanitizer = new StreamingDisplaySanitizer();
    const first = "<|channel|>final<|message|>Answer one.";
    expect(sanitizer.reasoningForDisplay(first).text).toBe(fullReasoningDisplay(first));
    const second = "A fresh thought without any markup.\n\n\nSecond paragraph.";
    expect(sanitizer.reasoningForDisplay(second)).toEqual({
      text: fullReasoningDisplay(second),
      soakText: null
    });
    expect(sanitizer.reasoningForDisplay("")).toEqual({ text: "", soakText: null });
  });

  it("sees a pattern whose whitespace run spans several scan windows", () => {
    const filler = "ordinary words about the cache and the retry path. ".repeat(10);
    const text = `${filler}

${" ".repeat(400)}

${filler}`;
    const sanitizer = new StreamingDisplaySanitizer();
    for (let end = 1; end <= text.length; end += 7) {
      const cumulative = text.slice(0, end);
      expect(sanitizer.reasoningForDisplay(cumulative).text).toBe(fullReasoningDisplay(cumulative));
    }
    expect(fullReasoningDisplay(text)).toBe(`${filler}\n\n${filler}`.trim());
  });

  it("keeps a signal found early in a long stream", () => {
    const sanitizer = new StreamingDisplaySanitizer();
    let text = "Opening thought.\n\n<system-reminder>do not show this</system-reminder>\n\n";
    for (let i = 0; i < 50; i++) {
      text += `Paragraph ${i} of ordinary reasoning about the cache.\n\n`;
      expect(sanitizer.reasoningForDisplay(text).text).toBe(fullReasoningDisplay(text));
    }
    expect(sanitizer.reasoningForDisplay(text).text).not.toContain("do not show this");
  });
});

describe("steering-echo-policy fast path", () => {
  it("normalizeUncontrolledProse equals stripHarnessControlProse when no signal is present", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const text = buildStream(seed, PLAIN);
      expect(hasHarnessControlSignal(text)).toBe(false);
      expect(normalizeUncontrolledProse(text)).toBe(stripHarnessControlProse(text));
    }
  });

  it("flags every control sample", () => {
    for (const sample of CONTROL) expect(hasHarnessControlSignal(sample)).toBe(true);
  });
});

describe("sanitizeUserVisibleAssistantText keeps what is not proven control text", () => {
  it("passes labels, fences, German and Japanese through untouched", () => {
    for (const label of LABELS) expect(sanitizeUserVisibleAssistantText(label)).toBe(label);
    const mixed =
      "Der Build läuft.\n\n更新しました。\n\n[Blocked: waiting for design]\nNächster Schritt.";
    expect(sanitizeUserVisibleAssistantText(mixed)).toBe(mixed);
  });

  it("removes a reminder block and a canary, nothing around them", () => {
    const text =
      "Erste Zeile.\n<system-reminder>\nskip it\n</system-reminder>\nZweite Zeile cx-0123456789abcdef.";
    expect(sanitizeUserVisibleAssistantText(text)).toBe("Erste Zeile.\n\nZweite Zeile .");
  });
});
