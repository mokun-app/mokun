import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../fuzz-config.js";

import { parseFrontmatter, parseFrontmatterDocument } from "./frontmatter-parser.js";
import { parseYamlSubset } from "./yaml-subset.js";

const YAML_GLYPHS = [
  "---",
  "...",
  ":",
  ": ",
  "- ",
  "-",
  "? ",
  "[",
  "]",
  "{",
  "}",
  ",",
  '"',
  "'",
  "|",
  ">",
  "|-",
  ">+",
  "#",
  " # c",
  "&a ",
  "*a",
  "!!str ",
  "%",
  "@",
  "`",
  "\t",
  "  ",
  "    ",
  "\n",
  "\r\n",
  "\\",
  "\\u00",
  "\\x4",
  "null",
  "~",
  "0x1F",
  "1e999",
  "key",
  "name: v",
  "list:\n  - a\n  - b"
];

const hostileYaml = fc
  .array(fc.oneof(fc.constantFrom(...YAML_GLYPHS), fc.string({ maxLength: 6 })), { maxLength: 40 })
  .map((parts) => parts.join(""));

/** @provenance design only a runaway loop or regex reaches this on a loaded machine */
const MAX_PARSE_MS = 5000;

const goodKey = fc.stringMatching(/^[a-z][a-z0-9_-]{0,10}$/);
const goodValue = fc.stringMatching(/^[A-Za-z][A-Za-z0-9 ._/-]{0,24}[A-Za-z0-9]$/);

/** Lines that are invalid on their own and cannot continue or open a neighbouring entry. */
const lineLocalJunk = fc.constantFrom(
  "]",
  "}",
  ": orphan",
  "@bad",
  "%bad",
  "`bad",
  "!!",
  "? ",
  "\t",
  "  # comment only",
  ",,,",
  "&",
  "*"
);

describe("YAML frontmatter properties", () => {
  it("never throws and always returns plain data, within a time bound", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          hostileYaml,
          fc.string({ maxLength: 200 }),
          fc.string({ unit: "binary", maxLength: 100 })
        ),
        (yaml) => {
          const start = performance.now();
          const doc = parseFrontmatterDocument(`---\n${yaml}\n---\nbody`);
          expect(typeof doc.body).toBe("string");
          expect(Object.getPrototypeOf(doc.data)).toBe(Object.prototype);
          const flat = parseFrontmatter(`---\n${yaml}\n---\nbody`);
          for (const value of Object.values(flat.meta)) {
            expect(typeof value === "string" || Array.isArray(value)).toBe(true);
          }
          expect(Object.getPrototypeOf(parseYamlSubset(yaml))).toBe(Object.prototype);
          // A raw document with no fence, or an unterminated one, is just a body.
          expect(parseFrontmatterDocument(yaml).body).toBeTypeOf("string");
          expect(performance.now() - start).toBeLessThan(MAX_PARSE_MS);
        }
      ),
      fuzzParams(500)
    );
  });

  it("a bad line costs only itself: every good key around it is read intact", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.tuple(goodKey, goodValue), {
          selector: ([k]) => k,
          minLength: 1,
          maxLength: 6
        }),
        fc.array(fc.tuple(fc.nat({ max: 6 }), lineLocalJunk), { minLength: 1, maxLength: 4 }),
        (entries, junk) => {
          const lines = entries.map(([k, v]) => `${k}: ${v}`);
          for (const [at, line] of junk) lines.splice(Math.min(at, lines.length), 0, line);
          const data = parseFrontmatterDocument(`---\n${lines.join("\n")}\n---\n`).data;
          for (const [key, value] of entries)
            expect(data[key], `${key} in ${JSON.stringify(lines)}`).toBe(value);
        }
      ),
      fuzzParams(400)
    );
  });

  it("an unterminated quote or bracket in one value leaves the keys before it intact", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.tuple(goodKey, goodValue), {
          selector: ([k]) => k,
          minLength: 1,
          maxLength: 5
        }),
        fc.constantFrom('"never closed', "'never closed", "[a, b", "{a: 1", "[", '"'),
        goodKey,
        (entries, broken, badKey) => {
          fc.pre(!entries.some(([k]) => k === badKey));
          const lines = [...entries.map(([k, v]) => `${k}: ${v}`), `${badKey}: ${broken}`];
          const data = parseFrontmatterDocument(`---\n${lines.join("\n")}\n---\n`).data;
          for (const [key, value] of entries) expect(data[key], key).toBe(value);
        }
      ),
      fuzzParams(200)
    );
  });

  it("an unterminated quote or bracket does not swallow the keys after it", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.tuple(goodKey, goodValue), {
          selector: ([k]) => k,
          minLength: 1,
          maxLength: 5
        }),
        fc.constantFrom('"never closed', "'never closed", "[a, b", "{a: 1"),
        goodKey,
        (entries, broken, badKey) => {
          fc.pre(!entries.some(([k]) => k === badKey));
          const lines = [`${badKey}: ${broken}`, ...entries.map(([k, v]) => `${k}: ${v}`)];
          const data = parseFrontmatterDocument(`---\n${lines.join("\n")}\n---\n`).data;
          for (const [key, value] of entries) expect(data[key], key).toBe(value);
        }
      ),
      fuzzParams(200)
    );
  });

  it("special key names stay data and never reach the prototype", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          "__proto__",
          "constructor",
          "prototype",
          "toString",
          "hasOwnProperty",
          "__defineGetter__"
        ),
        goodValue,
        (key, value) => {
          const doc = parseFrontmatterDocument(`---\n${key}: ${value}\nafter: ok\n---\n`);
          expect(Object.getPrototypeOf(doc.data)).toBe(Object.prototype);
          expect(doc.data.after).toBe("ok");
          expect(Object.hasOwn(doc.data, key)).toBe(true);
          expect(doc.data[key]).toBe(value);
          const flat = parseFrontmatter(`---\n${key}: ${value}\n---\n`);
          expect(Object.getPrototypeOf(flat.meta)).toBe(Object.prototype);
        }
      ),
      fuzzParams(40)
    );
  });

  it("reads back a mapping it was written from", () => {
    const scalar = fc.oneof(
      fc.string({ maxLength: 20 }).filter((s) => /^[ -~]*$/.test(s)),
      fc.integer({ min: -9999, max: 9999 }),
      fc.boolean()
    );
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.tuple(goodKey, fc.oneof(scalar, fc.array(scalar, { maxLength: 4 }))), {
          selector: ([k]) => k,
          maxLength: 6
        }),
        (entries) => {
          const emit = (value: unknown): string => JSON.stringify(value);
          const yaml = entries
            .map(([key, value]) =>
              Array.isArray(value)
                ? `${key}:\n${value.map((item) => `  - ${emit(item)}`).join("\n")}`
                : `${key}: ${emit(value)}`
            )
            .join("\n");
          const parsed = parseYamlSubset(yaml);
          for (const [key, value] of entries) {
            expect(parsed[key], `${key} in ${JSON.stringify(yaml)}`).toEqual(
              Array.isArray(value) && value.length === 0 ? null : value
            );
          }
        }
      ),
      fuzzParams(300)
    );
  });
});
