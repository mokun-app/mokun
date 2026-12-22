import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";

import {
  hasHarnessControlSignal,
  normalizeUncontrolledProse,
  stripHarnessControlProse
} from "./steering-echo-policy.js";

const squeeze = (text: string): string => text.replace(/\s+/g, "");

/** Prose without backticks, tildes or angle brackets, so it can neither open code nor a tag. */
const prose = fc
  .array(
    fc.oneof(
      fc.constantFrom(
        "Hello there.",
        "\n",
        "\n\n",
        "\n\n\n\n",
        "  \n",
        "Next step: run it.",
        "[1] see list"
      ),
      fc.string({ maxLength: 20 }).map((s) => s.replace(/[`~<>]/g, "."))
    ),
    { maxLength: 12 }
  )
  .map((parts) => parts.join(" "));

const fenceMarker = fc.constantFrom("```", "~~~");

/** A fenced block whose body may hold control markers, but no fence characters. */
const fenced = fc
  .tuple(
    fenceMarker,
    fc.constantFrom("", "ts", "json"),
    fc.array(
      fc.oneof(
        fc.constantFrom(
          "<system-reminder>do this</system-reminder>",
          '[REPAIR PACKET x] {"a":1}',
          "mokun-cx:abc-123",
          "cx-0123456789abcdef",
          "\n\n\n\n",
          "const a = 1;"
        ),
        fc.string({ maxLength: 20 }).map((s) => s.replace(/[`~]/g, "."))
      ),
      { maxLength: 6 }
    )
  )
  .map(([marker, lang, body]) => `${marker}${lang}\n${body.join("\n")}\n${marker}`);

const withFences = fc
  .array(
    fc.oneof(
      prose.map((p) => ({ code: false, text: p })),
      fenced.map((f) => ({ code: true, text: f }))
    ),
    {
      minLength: 1,
      maxLength: 6
    }
  )
  .map((pieces) => ({
    text: pieces.map((piece) => `\n${piece.text}\n`).join(""),
    fences: pieces.filter((piece) => piece.code).map((piece) => piece.text)
  }));

const reminderBlock = fc
  .string({ maxLength: 30 })
  .map((body) => `<system-reminder>${body.replace(/[`~<]/g, ".")}</system-reminder>`);

describe("stripHarnessControlProse properties", () => {
  it("never alters fenced code, whatever control markers sit inside or around it", () => {
    fc.assert(
      fc.property(withFences, reminderBlock, ({ text, fences }, reminder) => {
        const out = stripHarnessControlProse(`${reminder}\n${text}\n${reminder}`);
        for (const fence of fences) expect(out, fence).toContain(fence);
      }),
      fuzzParams(300)
    );
  });

  it("text without a control marker changes only in blank-line tidying", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          withFences.map((w) => w.text),
          prose,
          fc.string({ maxLength: 120 })
        ),
        (text) => {
          fc.pre(!hasHarnessControlSignal(text));
          const out = stripHarnessControlProse(text);
          expect(squeeze(out)).toBe(squeeze(text));
          expect(out).toBe(normalizeUncontrolledProse(text));
        }
      ),
      fuzzParams(400)
    );
  });

  it("removes a tagged block from prose and leaves the rest", () => {
    fc.assert(
      fc.property(prose, prose, reminderBlock, (before, after, reminder) => {
        const out = stripHarnessControlProse(`${before}\n${reminder}\n${after}`);
        expect(squeeze(out)).toBe(squeeze(`${before}${after}`));
      }),
      fuzzParams(300)
    );
  });

  it("is idempotent and total", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          withFences.map((w) => w.text),
          fc.string({ unit: "binary", maxLength: 150 }),
          reminderBlock
        ),
        (text) => {
          const once = stripHarnessControlProse(text);
          expect(typeof once).toBe("string");
          expect(stripHarnessControlProse(once)).toBe(once);
        }
      ),
      fuzzParams(300)
    );
  });

  it("finishes on many unclosed openers", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          "[REPAIR PACKET x] {",
          "<system-reminder>",
          "```\n",
          "[REPAIR PACKET] {\n["
        ),
        fc.integer({ min: 100, max: 3000 }),
        (unit, count) => {
          const start = performance.now();
          expect(typeof stripHarnessControlProse(unit.repeat(count))).toBe("string");
          expect(performance.now() - start).toBeLessThan(MAX_STRIP_MS);
        }
      ),
      fuzzParams(20, 40)
    );
  });
});

/** @provenance design only a runaway regex reaches this on a loaded machine */
const MAX_STRIP_MS = 5000;
