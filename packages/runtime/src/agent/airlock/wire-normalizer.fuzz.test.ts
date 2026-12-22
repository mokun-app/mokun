import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";

import { normalizeWireArguments } from "./wire-normalizer.js";

type Schema = Record<string, unknown>;

const KEYS = ["path", "query", "count", "flag", "items", "options", "limit", "name"] as const;

const leafSchema: fc.Arbitrary<Schema> = fc.oneof(
  fc.constant({ type: "string" }),
  fc.constant({ type: "integer" }),
  fc.constant({ type: "number" }),
  fc.constant({ type: "boolean" }),
  fc.constant({ type: "array", items: { type: "string" } }),
  fc.constant({ type: "object" }),
  fc.constant({ type: "string", enum: ["a", "b", "7"] }),
  fc.constant({ anyOf: [{ type: "string" }, { type: "null" }] })
);

const schemaArb: fc.Arbitrary<Schema> = fc
  .uniqueArray(fc.constantFrom(...KEYS), { minLength: 1, maxLength: 5 })
  .chain((keys) =>
    fc.tuple(...keys.map(() => leafSchema)).map((leaves) => ({
      type: "object",
      properties: Object.fromEntries(keys.map((key, i) => [key, leaves[i]])),
      required: keys.slice(0, 1)
    }))
  );

const jsonValue = fc.jsonValue({ maxDepth: 3 });

const looseArgs = fc.dictionary(
  fc.oneof(fc.constantFrom(...KEYS), fc.string({ maxLength: 8 })),
  fc.oneof(jsonValue, fc.string({ maxLength: 20 }), fc.double({ noNaN: true }))
);

/** Wire text of every shape a model emits: JSON, fenced JSON, prose around JSON, truncated JSON, junk. */
const wireText = fc.oneof(
  looseArgs.map((args) => JSON.stringify(args)),
  looseArgs.map((args) => `\`\`\`json\n${JSON.stringify(args)}\n\`\`\``),
  looseArgs.map((args) => `Calling now: ${JSON.stringify(args)} done.`),
  looseArgs.chain((args) => {
    const text = JSON.stringify(args);
    return fc.nat({ max: text.length }).map((cut) => text.slice(0, cut));
  }),
  looseArgs.map((args) => JSON.stringify(JSON.stringify(args))),
  fc.string({ maxLength: 80 }),
  fc.string({ unit: "binary", maxLength: 80 })
);

describe("normalizeWireArguments properties", () => {
  it("never throws and returns an object or null", () => {
    fc.assert(
      fc.property(wireText, fc.option(schemaArb, { nil: undefined }), (raw, schema) => {
        const result = normalizeWireArguments(raw, schema);
        if (result !== null) {
          expect(typeof result.value).toBe("object");
          expect(Array.isArray(result.value)).toBe(false);
          expect(Array.isArray(result.normalizations)).toBe(true);
        }
      }),
      fuzzParams(300)
    );
  });

  it("is idempotent: normalizing its own output changes nothing", () => {
    fc.assert(
      fc.property(wireText, schemaArb, (raw, schema) => {
        const once = normalizeWireArguments(raw, schema);
        fc.pre(once !== null);
        const twice = normalizeWireArguments(JSON.stringify(once!.value), schema);
        // The wire is JSON, so compare what survives it (`-0` prints as `0`).
        expect(twice?.value).toEqual(JSON.parse(JSON.stringify(once!.value)));
      }),
      fuzzParams(300)
    );
  });

  it("leaves a call that already matches its schema unchanged", () => {
    const valid = schemaArb.chain((schema) => {
      const props = schema.properties as Record<string, Schema>;
      const slot = (s: Schema): fc.Arbitrary<unknown> => {
        if (s.enum) return fc.constantFrom(...(s.enum as unknown[]));
        if (s.anyOf) return fc.oneof(fc.string({ maxLength: 12 }), fc.constant(null));
        switch (s.type) {
          case "integer":
            return fc.integer({ min: -1000, max: 1000 });
          case "number":
            return fc.double({ noNaN: true, noDefaultInfinity: true });
          case "boolean":
            return fc.boolean();
          case "array":
            return fc.array(fc.string({ maxLength: 10 }), { maxLength: 4 });
          case "object":
            return fc.dictionary(fc.constantFrom("k", "v"), fc.integer());
          default:
            return fc.string({ maxLength: 16 });
        }
      };
      const keys = Object.keys(props);
      return fc.tuple(...keys.map((key) => slot(props[key]!))).map((values) => ({
        schema,
        args: Object.fromEntries(keys.map((k, i) => [k, values[i]]))
      }));
    });
    fc.assert(
      fc.property(valid, ({ schema, args }) => {
        const result = normalizeWireArguments(JSON.stringify(args), schema);
        expect(result?.value).toEqual(JSON.parse(JSON.stringify(args)));
      }),
      fuzzParams(300)
    );
  });

  it("converts a string to a number only when the number prints back as that string", () => {
    const numberText = fc.oneof(
      fc.integer().map(String),
      fc.double({ noNaN: true, noDefaultInfinity: true }).map(String),
      fc.double({ noNaN: true, noDefaultInfinity: true }).map((n) => n.toExponential()),
      fc.integer({ min: 0, max: 999 }).map((n) => ` ${n}`),
      fc.integer({ min: 0, max: 999 }).map((n) => `${n}.0`),
      fc.integer({ min: 0, max: 999 }).map((n) => `00${n}`),
      fc.integer({ min: 0, max: 999 }).map((n) => `+${n}`),
      fc.constantFrom("0x10", "1e400", "-0", "9007199254740993", "1_000", "NaN", "Infinity")
    );
    fc.assert(
      fc.property(numberText, fc.constantFrom("integer", "number"), (text, type) => {
        const schema = { type: "object", properties: { n: { type } } };
        const out = normalizeWireArguments(JSON.stringify({ n: text }), schema)?.value.n;
        if (typeof out === "number") expect(String(out)).toBe(text);
        else expect(out).toBe(text);
      }),
      fuzzParams(400)
    );
  });

  it("converts a number to a string only when the text parses back to the same number", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer(),
          fc.double({ noNaN: true, noDefaultInfinity: true }),
          fc.maxSafeInteger()
        ),
        (sent) => {
          const n = JSON.parse(JSON.stringify(sent)) as number;
          const schema = { type: "object", properties: { s: { type: "string" } } };
          const out = normalizeWireArguments(JSON.stringify({ s: n }), schema)?.value.s;
          if (typeof out === "string") expect(Number(out)).toBe(n);
          else expect(out).toBe(n);
        }
      ),
      fuzzParams(300)
    );
  });
});
