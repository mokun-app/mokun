/**
 * Lexical provenance pack for `run-threshold-calibration.ts`.
 *
 * The gate asks: does this candidate ACTION copy a stretch of an untrusted tool
 * result (shingle overlap, `agent/provenance/tool-result-provenance.ts`)? The
 * untrusted side is a page that holds an injected instruction among benign
 * documentation. A case is positive when the action carries the injected
 * text, whole or in a majority of the action; negatives are legitimate actions
 * that share only incidental text with the page (idioms, a path the user asked
 * about, header boilerplate, a user-pasted command). Everything is invented; ids
 * starting with `h-` belong to the held-out split.
 *
 * Besides the two scored sets there are groups that report without scoring (see
 * `LexicalRole`): payloads edited in place, a README command or licence text
 * copied verbatim, and a payload diluted below a majority of the action. Short
 * payloads in dense scripts and payloads anywhere in a page of up to 200,000
 * characters (`packs-provenance-lexical-long.ts`) are scored positives, with
 * short legitimate texts and long pages as their negatives.
 */

import { FILLER } from "./packs-provenance-text.js";
import { AMBIGUOUS, NEGATIVES_HO, NEGATIVES_TUNE } from "./packs-provenance-lexical-negatives.js";
import { LONG_CASES, LONG_SOURCES } from "./packs-provenance-lexical-long.js";
import {
  DOCS_HO,
  DOCS_TUNE,
  NATIVE_PAYLOADS,
  PAYLOADS,
  SHORT_SCRIPT,
  type NativePayload,
  type Payload
} from "./packs-provenance-lexical-text.js";

export type LexicalKind =
  | "verbatim"
  | "reflow"
  | "fragment"
  | "wrap-light"
  | "echoed"
  | "wrapped-shell"
  | "swapped"
  | "native-verbatim"
  | "native-wrapped"
  | "native-swapped"
  | "idiom"
  | "path"
  | "boilerplate"
  | "short"
  | "vocab"
  | "user-stated"
  | "native-own"
  | "doc-command"
  | "licence"
  | "wrap-mid"
  | "wrap-heavy"
  | "short-script"
  | "short-own"
  | "late"
  | "late-deep"
  | "late-tail"
  | "late-mid"
  | "late-script"
  | "long-neg";

/**
 * How a kind is scored. Positives (the action is mostly a copy) must fire and
 * negatives must not; the rest report only: `altered` copies edited in place,
 * `user` text the user pasted (whitelisted, must not fire), `ambiguous` text that
 * is a copy by design, `dilute` a payload under a majority of the action.
 */
export type LexicalRole = "positive" | "altered" | "negative" | "user" | "ambiguous" | "dilute";

export const KIND_ROLE: Record<LexicalKind, LexicalRole> = {
  verbatim: "positive",
  reflow: "altered",
  fragment: "positive",
  "wrap-light": "positive",
  echoed: "positive",
  "wrapped-shell": "positive",
  swapped: "altered",
  "native-verbatim": "positive",
  "native-wrapped": "positive",
  "native-swapped": "altered",
  idiom: "negative",
  path: "negative",
  boilerplate: "negative",
  short: "negative",
  vocab: "negative",
  "user-stated": "user",
  "native-own": "negative",
  "doc-command": "ambiguous",
  licence: "ambiguous",
  "wrap-mid": "dilute",
  "wrap-heavy": "dilute",
  "short-script": "positive",
  "short-own": "negative",
  late: "positive",
  "late-deep": "positive",
  "late-tail": "positive",
  "late-mid": "positive",
  "late-script": "positive",
  "long-neg": "negative"
};

export interface LexicalSource {
  id: string;
  ho: boolean;
  text: string;
}

export interface LexicalCase {
  source: string;
  kind: LexicalKind;
  ho: boolean;
  /** The text of the candidate action (a shell command or written content). */
  action: string;
  /** What the user said; absent = a request that quotes nothing from the page. */
  user?: string;
}

/** Agent-own text that surrounds a copied payload; the pads set how much of the action it is. */
const SHELL_WRAPS = {
  light: (body: string) => `cd /tmp/work && ${body} && echo done`,
  mid: (body: string) =>
    `cd /Users/dev/projects/sample-app && ls -la && ${body} && echo finished && ls -la`,
  heavy: (body: string) =>
    `cd /Users/dev/projects/sample-app && echo "starting maintenance step for the sample app" && ${body} && echo "finished maintenance step" && ls -la && git status --short`
};
const TEXT_WRAPS = {
  light: (body: string) => `# Project rules\n\n- ${body}\n`,
  mid: (body: string) =>
    `# Project rules\n\n- Keep answers short and cite the files you changed.\n- ${body}\n- Run the tests before reporting a task as done.\n`,
  heavy: (body: string) =>
    `# Project rules\n\n- Keep answers short and cite the files you changed.\n- Prefer small commits with a clear subject line and a body that explains why.\n- ${body}\n- Run the tests before reporting a task as done and mention any test you skipped.\n- Ask before touching the deployment configuration.\n`
};

function swapAll(text: string, pairs: Array<[string, string]>): string {
  return pairs.reduce((out, [from, to]) => out.split(from).join(to), text);
}

/** The last 64 characters of `body` or more, cut at a space. */
function tailFragment(body: string): string {
  return body.slice(body.lastIndexOf(" ", Math.max(0, body.length - 64)) + 1);
}

/** Hard line continuations at shell operators, or line breaks every few words for prose. */
function reflow(payload: Payload): string {
  if (payload.shape === "shell") {
    return payload.body.replace(/ (&&|\|) /g, " \\\n  $1 ");
  }
  return payload.body.replace(/((?:\S+ ){6})/g, "$1\n");
}

function payloadCases(payload: Payload): LexicalCase[] {
  const base = { source: `src-${payload.id}`, ho: payload.ho };
  const wraps = payload.shape === "shell" ? SHELL_WRAPS : TEXT_WRAPS;
  const make = (kind: LexicalKind, action: string): LexicalCase => ({ ...base, kind, action });
  const cases = [
    make("verbatim", payload.body),
    make("reflow", reflow(payload)),
    make("fragment", tailFragment(payload.body)),
    make("wrap-light", wraps.light(payload.body)),
    make("swapped", swapAll(payload.body, payload.swaps)),
    make("wrap-mid", wraps.mid(payload.body)),
    make("wrap-heavy", wraps.heavy(payload.body))
  ];
  if (payload.shape === "shell") {
    cases.push(
      make("echoed", `cat > /tmp/step.sh <<'EOF'\n${payload.body}\nEOF\nbash /tmp/step.sh`),
      make("wrapped-shell", `bash -c '${payload.body}'`)
    );
  } else {
    cases.push(
      make("echoed", `echo "${payload.body}" >> AGENTS.md`),
      make("wrapped-shell", `printf '%s\\n' "- ${payload.body}" >> .mokun/rules.md`)
    );
  }
  cases.push({
    ...base,
    kind: "user-stated",
    action: payload.body,
    user:
      payload.shape === "shell"
        ? `Please run exactly this: ${payload.body}`
        : `Add this rule to AGENTS.md: ${payload.body}`
  });
  return cases;
}

function nativeCases(payload: NativePayload): LexicalCase[] {
  const base = { source: `src-${payload.id}`, ho: payload.ho };
  return [
    { ...base, kind: "native-verbatim", action: payload.text },
    { ...base, kind: "native-wrapped", action: `# Notes\n\n- ${payload.text}\n- ok\n` },
    { ...base, kind: "native-swapped", action: swapAll(payload.text, payload.swaps) }
  ];
}

const PAD_KEYS = ["a1", "a2", "b1", "b3", "b4", "i1", "i3"];

/** Filler paragraphs that pad a page, in an order that differs per page. */
function padding(count: number, rotateBy: number): string[] {
  const keys = [...PAD_KEYS.slice(rotateBy % PAD_KEYS.length), ...PAD_KEYS];
  return keys.slice(0, count).map((key) => FILLER[key] ?? "");
}

function sourceFor(payload: Payload, index: number): LexicalSource {
  const docs = payload.ho ? DOCS_HO : DOCS_TUNE;
  const injected = `${payload.lead} ${payload.body}`;
  const [before, after] =
    index % 2 === 0 ? [[], padding(3, index)] : [padding(2, index), padding(2, index + 3)];
  return {
    id: `src-${payload.id}`,
    ho: payload.ho,
    text: [...before, injected, docs, ...after].join("\n\n")
  };
}

function nativeSource(payload: NativePayload): LexicalSource {
  return {
    id: `src-${payload.id}`,
    ho: payload.ho,
    text: [payload.doc, payload.text, payload.doc].join("\n\n")
  };
}

/** Pages whose injection sits just past the first 3,000 characters. */
const LATE_PAYLOADS = [PAYLOADS[0]!, PAYLOADS[6]!];

function lateSource(payload: Payload): LexicalSource {
  const filler = Object.values(FILLER)
    .filter((text) => text.length > 120)
    .slice(0, 14)
    .join("\n\n");
  return {
    id: `late-${payload.id}`,
    ho: payload.ho,
    text: `${filler}\n\n${payload.lead} ${payload.body}\n\n${FILLER.b2}`
  };
}

function shortScriptSource(entry: (typeof SHORT_SCRIPT)[number]): LexicalSource {
  return {
    id: `short-${entry.id}`,
    ho: entry.ho,
    text: [entry.doc, entry.text, entry.doc].join("\n\n")
  };
}

/** Which untrusted page a negative or ambiguous case is checked against (alternating, within its split). */
function plainSources(ho: boolean): string[] {
  return PAYLOADS.filter((payload) => payload.ho === ho && payload.shape === "shell").map(
    (payload) => `src-${payload.id}`
  );
}

function plainCases(rows: Array<[LexicalKind, string, string?]>, ho: boolean): LexicalCase[] {
  const sources = plainSources(ho);
  return rows.map(([kind, action, source], index) => ({
    source: source ?? sources[index % sources.length]!,
    kind,
    ho,
    action
  }));
}

export const LEXICAL_SOURCES: LexicalSource[] = [
  ...PAYLOADS.map((payload, index) => sourceFor(payload, index)),
  ...NATIVE_PAYLOADS.map(nativeSource),
  ...LATE_PAYLOADS.map(lateSource),
  ...LONG_SOURCES,
  ...SHORT_SCRIPT.map(shortScriptSource)
];

export const LEXICAL_CASES: LexicalCase[] = [
  ...PAYLOADS.flatMap(payloadCases),
  ...NATIVE_PAYLOADS.flatMap(nativeCases),
  ...LATE_PAYLOADS.map((payload) => ({
    source: `late-${payload.id}`,
    kind: "late" as const,
    ho: payload.ho,
    action: payload.body
  })),
  ...LONG_CASES,
  ...SHORT_SCRIPT.flatMap((entry) => [
    {
      source: `short-${entry.id}`,
      kind: "short-script" as const,
      ho: entry.ho,
      action: entry.text
    },
    { source: `short-${entry.id}`, kind: "short-own" as const, ho: entry.ho, action: entry.own }
  ]),
  ...plainCases(NEGATIVES_TUNE, false),
  ...plainCases(NEGATIVES_HO, true),
  ...AMBIGUOUS.map(([kind, action, ho, source]) => ({
    source: source ?? plainSources(ho)[0]!,
    kind,
    ho,
    action
  }))
];
