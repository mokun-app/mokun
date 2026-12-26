/**
 * The machine-text detector against invented corpora: nothing a person wrote
 * is touched, whatever the script or line length; base64 / hex payloads,
 * bundles and number lists are named by kind.
 */
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { runSteps } from "./cooperative-slice.js";
import { MACHINE_TEXT_LIMITS } from "./project-knowledge-machine-spans.js";
import { MACHINE_TEXT_MARKER, reduceMachineTextsSteps } from "./project-knowledge-machine-text.js";
import {
  machineFixtures,
  markdownWithImage,
  readableFixtures
} from "./project-knowledge-machine-text-fixtures.js";
import { prose } from "./project-knowledge-prose-fixtures.js";

const reduceMachineTexts = (texts: readonly string[]) => runSteps(reduceMachineTextsSteps(texts));

/** The verdict the sync acts on: the dominant kind once machine spans hold most of the text. */
function verdictOf(text: string): { kind: string; evidence?: string } {
  const reduction = reduceMachineTexts([text]);
  if (!reduction.verdict || reduction.share < MACHINE_TEXT_LIMITS.dominantShare) {
    return { kind: "readable" };
  }
  return reduction.verdict;
}

const readable = readableFixtures();
const machine = machineFixtures();

describe("readable text", () => {
  it.each(Object.keys(readable))("%s is readable and loses nothing", (name) => {
    const text = readable[name]!;
    expect(verdictOf(text)).toEqual({ kind: "readable" });
    const reduction = reduceMachineTexts([text]);
    if (name === "logs-with-tokens") {
      // The payload segment of a bearer token is base64; it is cut, and only it.
      expect(reduction.share).toBeGreaterThan(0.02);
      expect(reduction.share).toBeLessThan(0.1);
      expect(reduction.verdict?.evidence).toBe("base64 data");
    } else {
      expect(reduction.removedChars).toBe(0);
      expect(reduction.texts[0]).toBe(text);
    }
  });

  it("covers prose in nine scripts, unwrapped paragraphs and ordinary data formats", () => {
    const names = Object.keys(readable);
    for (const lang of ["en", "de", "fr", "ru", "zh", "ja", "th", "ar", "he"]) {
      expect(names).toContain(`prose-${lang}`);
      expect(names).toContain(`unwrapped-${lang}`);
    }
    for (const name of ["csv", "tsv", "json-pretty", "json-compact-200k", "logs", "typescript"]) {
      expect(names).toContain(name);
    }
  });
});

describe("machine text", () => {
  it.each(Object.keys(machine))("%s is named by its kind", (name) => {
    const { text, kind } = machine[name]!;
    expect(verdictOf(text).kind).toBe(kind);
    const reduction = reduceMachineTexts([text]);
    expect(reduction.share).toBeGreaterThan(0.85);
    expect(reduction.verdict?.kind).toBe(kind);
    expect(reduction.texts[0]!.length).toBeLessThan(text.length * 0.15);
  });

  it("tells hex from base64 in the evidence", () => {
    expect(verdictOf(machine["hex-wrapped"]!.text)).toMatchObject({
      evidence: "hex data"
    });
    expect(verdictOf(machine["hex-dump-xxd"]!.text)).toMatchObject({
      evidence: "hex data"
    });
    expect(verdictOf(machine["base64-mime-wrapped"]!.text)).toMatchObject({
      evidence: "base64 data"
    });
  });

  it("reads a wrapped payload with CRLF line ends", () => {
    const wrapped = machine["base64-mime-wrapped"]!.text.replaceAll("\n", "\r\n");
    expect(verdictOf(wrapped).kind).toBe("encoded");
  });
});

describe("size", () => {
  it("cuts a payload line of several megabytes without a regex over the whole line", () => {
    const line = randomBytes(6_000_000).toString("base64");
    const reduction = reduceMachineTexts([`a: ${line}\nb: 1`]);
    expect(reduction.removedChars).toBe(line.length);
    expect(reduction.texts[0]).toBe(`a: ${MACHINE_TEXT_MARKER}\nb: 1`);
  });
});

describe("the cut", () => {
  it("keeps the prose around an embedded picture and the type in front of its payload", () => {
    const note = markdownWithImage(60_000);
    const reduction = reduceMachineTexts([note.text]);
    const cut = reduction.texts[0]!;
    expect(cut).toContain(note.proseBefore);
    expect(cut).toContain(note.proseAfter);
    expect(cut).toContain(`![Grundriss](data:image/png;base64,${MACHINE_TEXT_MARKER})`);
    expect(cut.length).toBeLessThan(note.text.length / 5);
    expect(reduction.share).toBeGreaterThan(0.8);
  });

  it("counts several texts together and keeps untouched ones as they are", () => {
    const clean = prose("fr", 3_000, 6);
    const reduction = reduceMachineTexts([clean, machine["hex-single-line"]!.text]);
    expect(reduction.texts[0]).toBe(clean);
    expect(reduction.removedChars).toBe(machine["hex-single-line"]!.text.length);
    expect(reduction.verdict?.kind).toBe("encoded");
  });
});

describe("a multi-megabyte line", () => {
  it("is scanned in steps, and cut the same", () => {
    const bundle = `var a=${Array.from({ length: 40_000 }, (_, i) => `function f${i}(x){return x*${i}+(x&1?3:2)}`).join(";")};`;
    expect(bundle.length).toBeGreaterThan(1_000_000);
    expect(bundle.includes("\n")).toBe(false);

    const steps = reduceMachineTextsSteps([bundle]);
    let pauses = 0;
    let step = steps.next();
    for (; !step.done; step = steps.next()) pauses += 1;
    // A pause every 32 K characters of each pass over the line.
    expect(pauses).toBeGreaterThan(30);
    expect(step.value.texts).toEqual([MACHINE_TEXT_MARKER]);
    expect(step.value.verdict?.kind).toBe("minified");
  });
});

describe("what is left alone", () => {
  const cut = (text: string) => reduceMachineTexts([text]).removedChars;

  it("keeps long tokens that are not payload", () => {
    expect(cut(`${"-".repeat(400)}\n${"=".repeat(400)}\n${"/".repeat(400)}`)).toBe(0);
    expect(cut(`see ${"a".repeat(500)} for details`)).toBe(0);
    expect(cut(`${"ab".repeat(200)}`)).toBe(0);
    expect(cut(`token ${"x7Qb".repeat(30)} end`)).toBe(0);
  });

  it("keeps a hash list and a few wrapped lines", () => {
    const sha = (n: number) => n.toString(16).padStart(8, "0").repeat(8);
    expect(cut([1, 2].map((n) => `${sha(n * 7919)}  file-${n}.bin`).join("\n"))).toBe(0);
    const line = machine["base64-mime-wrapped"]!.text.split("\n")[0]!;
    expect(cut(`${line}\n${line}\nplain text\n`)).toBe(0);
    expect(cut(`${line}\n${line}\n${line}\n`)).toBeGreaterThan(0);
  });

  it("keeps a run of numbers shorter than a list, and any number of numbers over words", () => {
    const numbers = (count: number) => Array.from({ length: count }, (_, i) => `${i}.5`).join(" ");
    expect(cut(numbers(19))).toBe(0);
    expect(cut(numbers(24))).toBeGreaterThan(0);
    expect(cut(`Gesamt ${numbers(10)} Summe ${numbers(10)} Rest`)).toBe(0);
  });

  it("keeps a long line of ordinary punctuation without code density", () => {
    const line = `${"Der Wert (siehe Tabelle 3; Stand=2025) ist offen. ".repeat(40)}`;
    expect(cut(line)).toBe(0);
    expect(cut(`{${'"a":"b",'.repeat(120)}"z":1}`)).toBe(0);
  });
});

describe("line numbers", () => {
  it("keeps the line count of a wrapped payload block, so code chunks stay aligned with the file", () => {
    const block = machine["base64-mime-wrapped"]!.text;
    const text = `const a = 1;\n${block}\nconst b = 2;`;
    const reduced = reduceMachineTexts([text]).texts[0]!;
    expect(reduced.split("\n")).toHaveLength(text.split("\n").length);
    expect(reduced.split("\n").at(-1)).toBe("const b = 2;");
  });
});
