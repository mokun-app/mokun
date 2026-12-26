import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";

import {
  parseJsonLenient,
  repairJsonLikeToolString,
  repairJsonText,
  type ParseJsonLenientOptions
} from "./json-repair.js";
import { prepareJsonDocumentWrite } from "./json-document.js";

const container = fc.oneof(
  fc.array(fc.jsonValue({ maxDepth: 3 }), { maxLength: 6 }),
  fc.dictionary(fc.string({ maxLength: 8 }), fc.jsonValue({ maxDepth: 3 }), { maxKeys: 6 })
);

/** Valid, damaged, fenced and junk inputs, the shapes a model produces. */
const hostileText = fc.oneof(
  container.map((value) => JSON.stringify(value)),
  container.chain((value) => {
    const text = JSON.stringify(value);
    return fc.nat({ max: text.length }).map((cut) => text.slice(0, cut));
  }),
  container.map((value) => JSON.stringify(value).replace(/"/g, "'")),
  container.map((value) => JSON.stringify(value).replace(/,/g, ",,")),
  container.map((value) => `Here you go: ${JSON.stringify(value)} hope that helps`),
  container.map((value) => `{"content": "${JSON.stringify(value).replace(/\\/g, "")}`),
  fc.string({ maxLength: 120 }),
  fc.string({ unit: "binary", maxLength: 120 }),
  fc
    .array(fc.constantFrom("{", "}", "[", "]", '"', ",", ":", "\\", "\n", "1", "t", "n", " "), {
      maxLength: 80
    })
    .map((parts) => parts.join(""))
);

const optionSets: ParseJsonLenientOptions[] = [
  {},
  { extractFromProse: false },
  { expectRoot: "object" },
  { expectRoot: "container", extractFromProse: false },
  { extractFromProse: true, expectRoot: "any" }
];

/** @provenance design a repair that needs seconds on 120 characters is a runaway path */
const MAX_REPAIR_MS = 5000;

describe("json repair properties", () => {
  it("never throws, and an ok result carries text that parses to its value", () => {
    fc.assert(
      fc.property(hostileText, fc.constantFrom(...optionSets), (raw, options) => {
        const start = performance.now();
        const result = parseJsonLenient(raw, options);
        expect(performance.now() - start).toBeLessThan(MAX_REPAIR_MS);
        if (result.ok) {
          expect(JSON.parse(result.text)).toEqual(result.value);
          expect(result.repaired).toBe(result.notes.length > 0 || result.text !== raw.trim());
        } else {
          expect(result.error.length).toBeGreaterThan(0);
        }
        expect(typeof repairJsonLikeToolString(raw)).toBe("string");
        const text = repairJsonText(raw, options);
        if (text !== null) expect(() => JSON.parse(text)).not.toThrow();
        const write = prepareJsonDocumentWrite(raw);
        expect(typeof write.content).toBe("string");
      }),
      fuzzParams(300)
    );
  });

  it("valid JSON round-trips unchanged through every entry point", () => {
    fc.assert(
      fc.property(
        container,
        fc.constantFrom(...optionSets),
        fc.constantFrom(0, 2),
        (value, options, indent) => {
          fc.pre(!(Array.isArray(value) && options.expectRoot === "object"));
          const text = JSON.stringify(value, null, indent);
          const result = parseJsonLenient(`\n ${text}\t`, options);
          expect(result.ok).toBe(true);
          if (!result.ok) return;
          expect(result.repaired).toBe(false);
          expect(result.value).toEqual(JSON.parse(text));
          expect(result.text).toBe(text);
          expect(repairJsonLikeToolString(text)).toBe(text);
          expect(prepareJsonDocumentWrite(text)).toEqual({ content: text, repaired: false });
          if (!Array.isArray(value)) expect(repairJsonText(text)).toBe(text);
        }
      ),
      fuzzParams(300)
    );
  });

  it("repairing the repaired text is the identity", () => {
    fc.assert(
      fc.property(hostileText, (raw) => {
        const first = parseJsonLenient(raw);
        fc.pre(first.ok);
        if (!first.ok) return;
        const second = parseJsonLenient(first.text);
        expect(second.ok && second.repaired).toBe(false);
        expect(second.ok && second.value).toEqual(first.value);
      }),
      fuzzParams(300)
    );
  });

  it("a prefix of valid JSON is repaired to something that parses or refused, never half-trusted", () => {
    fc.assert(
      fc.property(container, fc.double({ min: 0, max: 1, noNaN: true }), (value, share) => {
        const text = JSON.stringify(value);
        const result = parseJsonLenient(text.slice(0, Math.floor(text.length * share)));
        if (result.ok) expect(() => JSON.parse(result.text)).not.toThrow();
      }),
      fuzzParams(200)
    );
  });
});
