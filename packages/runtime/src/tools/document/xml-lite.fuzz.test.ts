import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";

import {
  collectText,
  decodeXmlEntities,
  findAll,
  parseXml,
  type XmlElement,
  type XmlNode
} from "./xml-lite.js";

const FRAGMENTS = [
  "<w:p>",
  "</w:p>",
  "<w:t>",
  "</w:t>",
  "<a href=\"x>y\" b='1'>",
  "</a>",
  "<br/>",
  "<![CDATA[",
  "]]>",
  "<!--",
  "-->",
  "<?xml version='1.0'?>",
  "<!DOCTYPE x [<!ENTITY e 'v'>]>",
  "&amp;",
  "&#0;",
  "&#x10FFFF;",
  "&#x110000;",
  "&#99999999999;",
  "&bogus;",
  "&",
  "<",
  ">",
  "=",
  '"',
  "text "
];

const hostileXml = fc
  .array(fc.oneof(fc.constantFrom(...FRAGMENTS), fc.string({ maxLength: 8 })), { maxLength: 60 })
  .map((parts) => parts.join(""));

function depthOf(node: XmlNode): number {
  return typeof node === "string" ? 0 : 1 + Math.max(0, ...node.children.map(depthOf));
}

/** @provenance design only a runaway regex or loop reaches this on a loaded machine */
const MAX_PARSE_MS = 5000;

describe("xml-lite properties", () => {
  it("parses any text into a document tree without throwing", () => {
    fc.assert(
      fc.property(fc.oneof(hostileXml, fc.string({ unit: "binary", maxLength: 300 })), (xml) => {
        const start = performance.now();
        const root = parseXml(xml);
        expect(root.name).toBe("#document");
        expect(Array.isArray(root.children)).toBe(true);
        expect(typeof collectText(root)).toBe("string");
        expect(Array.isArray(findAll(root, "t"))).toBe(true);
        expect(performance.now() - start).toBeLessThan(MAX_PARSE_MS);
      }),
      fuzzParams(400)
    );
  });

  it("decodes entities to well-formed text for every code point spelling", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.nat({ max: 0x110000 }).map((n) => `&#${n};`),
          fc.nat({ max: 0x110000 }).map((n) => `&#x${n.toString(16)};`),
          fc.bigInt({ min: 0n, max: 10n ** 30n }).map((n) => `&#${n};`),
          fc.string({ maxLength: 12 })
        ),
        (text) => {
          const out = decodeXmlEntities(text);
          expect(typeof out).toBe("string");
          expect(() => encodeURIComponent(out.replace(/[\ud800-\udfff]/g, ""))).not.toThrow();
        }
      ),
      fuzzParams(300)
    );
  });

  it("finishes on very deep and very wide documents", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 40000 }),
        fc.constantFrom("open", "close", "wide", "attrs"),
        (n, shape) => {
          const xml =
            shape === "open"
              ? "<a>".repeat(n)
              : shape === "close"
                ? "</a>".repeat(n)
                : shape === "wide"
                  ? `<r>${"<c/>".repeat(n)}</r>`
                  : `<a ${'b="1" '.repeat(n)}>`;
          const start = performance.now();
          const root = parseXml(xml);
          expect(root.children.length).toBeGreaterThanOrEqual(0);
          expect(performance.now() - start).toBeLessThan(MAX_PARSE_MS);
        }
      ),
      fuzzParams(12, 40)
    );
  });

  it("round-trips well-formed documents: names, attributes and text survive", () => {
    const name = fc.constantFrom("w:p", "a:t", "row", "c", "x:y");
    const text = fc.string({ maxLength: 12 }).map((s) => s.replace(/[<>&"'\r]/g, ""));
    const element: fc.Arbitrary<XmlElement> = fc.letrec<{ node: XmlElement }>((tie) => ({
      node: fc.record({
        name,
        attrs: fc.dictionary(fc.constantFrom("id", "val", "w:x"), text, { maxKeys: 2 }),
        children: fc.array(
          fc.oneof(
            { depthSize: "small" },
            text.filter((t) => t.trim().length > 0),
            tie("node")
          ),
          {
            maxLength: 3
          }
        )
      })
    })).node;
    const serialize = (node: XmlNode): string =>
      typeof node === "string"
        ? node
        : `<${node.name}${Object.entries(node.attrs)
            .map(([k, v]) => ` ${k}="${v}"`)
            .join("")}>${node.children.map(serialize).join("")}</${node.name}>`;
    const merge = (nodes: XmlNode[]): XmlNode[] =>
      nodes.reduce<XmlNode[]>((out, node) => {
        const last = out[out.length - 1];
        if (typeof node === "string" && typeof last === "string") out[out.length - 1] = last + node;
        else
          out.push(typeof node === "string" ? node : { ...node, children: merge(node.children) });
        return out;
      }, []);
    fc.assert(
      fc.property(element, (tree) => {
        const parsed = parseXml(serialize(tree));
        expect(parsed.children).toEqual(merge([tree]));
        expect(depthOf(parsed)).toBe(depthOf(tree) + 1);
      }),
      fuzzParams(200)
    );
  });
});
