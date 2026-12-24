import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

import { strFromU8, unzipSync } from "fflate";
import { afterAll, describe, expect, it } from "vitest";

import { groupSlideShapes } from "./artifact-export-pptx-groups.js";
import { buildEditableDeck, exportEditableDeck } from "./artifact-export-pptx-editable.js";
import type { SlideLayer } from "./artifact-export-pptx-layers.js";
import { disposeAllWarmBrowsers } from "../browser-verify/warm-session.js";
import type { DeckTextBox } from "../deck/deck-slide-text-script.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

interface Frame {
  x: number;
  y: number;
  cx: number;
  cy: number;
}

interface Shape {
  kind: "group" | "pic" | "sp";
  id: number;
  name: string;
  frame: Frame | null;
  /** A group's child coordinate space. */
  child: Frame | null;
  text: string;
  children: Shape[];
}

const frameOf = (match: RegExpExecArray | null, at: number): Frame | null =>
  match
    ? {
        x: Number(match[at]),
        y: Number(match[at + 1]),
        cx: Number(match[at + 2]),
        cy: Number(match[at + 3])
      }
    : null;

/** The slide's shape tree: groups with their members, in document order. */
function shapeTree(xml: string): Shape[] {
  const roots: Shape[] = [];
  const open: Shape[] = [];
  const add = (shape: Shape) =>
    (open.length > 0 ? open[open.length - 1]!.children : roots).push(shape);
  for (const token of xml.matchAll(/<p:grpSp>|<\/p:grpSp>|<p:(sp|pic)>[\s\S]*?<\/p:\1>/g)) {
    if (token[0] === "</p:grpSp>") {
      open.pop();
      continue;
    }
    const body = token[0] === "<p:grpSp>" ? xml.slice(token.index, token.index + 900) : token[0];
    const name = /<p:cNvPr id="(\d+)" name="([^"]*)"/.exec(body)!;
    const shape: Shape = {
      kind: token[0] === "<p:grpSp>" ? "group" : (token[1] as "sp" | "pic"),
      id: Number(name[1]),
      name: name[2]!,
      frame: frameOf(
        /<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(body),
        1
      ),
      child: frameOf(
        /<a:chOff x="(-?\d+)" y="(-?\d+)"\s*\/>\s*<a:chExt cx="(\d+)" cy="(\d+)"/.exec(body),
        1
      ),
      text: [...body.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" "),
      children: []
    };
    add(shape);
    if (shape.kind === "group") open.push(shape);
  }
  return roots;
}

const leaves = (shapes: readonly Shape[]): Shape[] =>
  shapes.flatMap((shape) => (shape.kind === "group" ? leaves(shape.children) : [shape]));
const groupsIn = (shapes: readonly Shape[]): Shape[] =>
  shapes.flatMap((shape) => (shape.kind === "group" ? [shape, ...groupsIn(shape.children)] : []));
const allIds = (xml: string) => [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => m[1]!);

function union(frames: readonly Frame[]): Frame {
  const x = Math.min(...frames.map((f) => f.x));
  const y = Math.min(...frames.map((f) => f.y));
  return {
    x,
    y,
    cx: Math.max(...frames.map((f) => f.x + f.cx)) - x,
    cy: Math.max(...frames.map((f) => f.y + f.cy)) - y
  };
}

/** Every group's frame is the union of its members' frames, and its child space is the slide's. */
function expectFramesToHold(shapes: readonly Shape[]): void {
  for (const group of groupsIn(shapes)) {
    const frames = group.children.map((child) => child.frame!);
    expect(group.frame).toEqual(union(frames));
    expect(group.child).toEqual(group.frame);
  }
}

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64"
);

const layer = (id: number, key: number, extra: Partial<SlideLayer> = {}): SlideLayer => ({
  id,
  mode: "atomic",
  image: TINY_PNG,
  x: 10 * id,
  y: 20,
  w: 100,
  h: 50,
  key,
  ...extra
});

const textBox = (paintKey: number, x: number, parent?: number): DeckTextBox => ({
  x,
  y: 90,
  w: 80,
  h: 30,
  wrap: false,
  rtl: false,
  indentPx: 0,
  paintKey,
  ...(parent === undefined ? {} : { parent }),
  paragraphs: [
    {
      runs: [
        {
          text: `label ${paintKey}`,
          font: "Arial",
          sizePx: 20,
          bold: false,
          italic: false,
          underline: false,
          strike: false,
          color: "112233",
          alpha: 1,
          spacingPx: 0
        }
      ],
      align: "left",
      lineHeightPx: 24,
      spaceBeforePx: 0,
      level: 0
    }
  ]
});

function withoutParent<T extends { parent?: number }>(item: T): T {
  const copy = { ...item };
  delete copy.parent;
  return copy;
}

async function slideXml(captures: Parameters<typeof buildEditableDeck>[0]): Promise<string> {
  const body = await buildEditableDeck(captures, "fixture");
  return strFromU8(unzipSync(new Uint8Array(body))["ppt/slides/slide1.xml"]!);
}

describe("grouped slide XML", () => {
  const layers = [
    layer(0, 1, { mode: "own" }),
    layer(1, 3, { parent: 0 }),
    layer(2, 5, { mode: "own" }),
    layer(3, 7, { parent: 2 })
  ];
  const boxes = [textBox(2, 15, 0), textBox(4, 15), textBox(6, 35, 2)];
  const capture = (withParents: boolean) => ({
    image: TINY_PNG,
    text: { width: 1920, height: 1080, boxes: withParents ? boxes : boxes.map(withoutParent) },
    layers: withParents ? layers : layers.map(withoutParent),
    notes: ""
  });

  it("writes a card and its content as one group whose frame is the union of its members", async () => {
    const xml = await slideXml([capture(true)]);
    const tree = shapeTree(xml);
    expect(tree.map((shape) => shape.kind)).toEqual(["group", "sp", "group"]);
    expect(tree[0]!.children.map((shape) => shape.kind)).toEqual(["pic", "sp", "pic"]);
    expect(tree[2]!.children.map((shape) => shape.kind)).toEqual(["pic", "sp", "pic"]);
    expectFramesToHold(tree);
    const ids = allIds(xml);
    expect(new Set(ids).size).toBe(ids.length);
    expect(tree.filter((shape) => shape.kind === "group").map((shape) => shape.name)).toEqual([
      "Group 1",
      "Group 2"
    ]);
  });

  it("keeps every picture and text box in the stacking order of the ungrouped slide", async () => {
    const grouped = leaves(shapeTree(await slideXml([capture(true)])));
    const loose = leaves(shapeTree(await slideXml([capture(false)])));
    expect(grouped.map((shape) => [shape.kind, shape.name, shape.text])).toEqual(
      loose.map((shape) => [shape.kind, shape.name, shape.text])
    );
    expect(groupsIn(shapeTree(await slideXml([capture(false)])))).toHaveLength(0);
  });

  it("names pictures and text boxes the way PowerPoint numbers its own", async () => {
    const names = leaves(shapeTree(await slideXml([capture(true)]))).map((shape) => shape.name);
    expect(names).toEqual([
      "Picture 1",
      "Text 1",
      "Picture 2",
      "Text 2",
      "Picture 3",
      "Text 3",
      "Picture 4"
    ]);
  });
});

describe("groupSlideShapes", () => {
  const pic = (id: number, name: string, x: number) =>
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}" descr="x"></p:cNvPr></p:nvPicPr><p:spPr><a:xfrm><a:off x="${x}" y="0"/><a:ext cx="10" cy="10"/></a:xfrm></p:spPr></p:pic>`;
  const slide = (shapes: string) =>
    `<p:sld><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/></a:xfrm></p:grpSpPr>${shapes}</p:spTree></p:cSld></p:sld>`;
  const tree = [{ group: 1, members: [{ part: 0 }, { part: 1 }] }];

  it("returns the slide unchanged when its shapes are not the named sequence the export wrote", () => {
    const xml = slide(pic(2, "Picture 1", 0) + pic(3, "Picture 9", 20));
    expect(groupSlideShapes(xml, ["Picture 1", "Picture 2"], tree)).toBe(xml);
    expect(groupSlideShapes(xml, ["Picture 1"], tree)).toBe(xml);
    const stray = slide(`${pic(2, "Picture 1", 0)}<p:cxnSp/>`);
    expect(groupSlideShapes(stray, ["Picture 1"], [{ group: 1, members: [{ part: 0 }] }])).toBe(
      stray
    );
    expect(groupSlideShapes("<p:sld/>", [], [])).toBe("<p:sld/>");
  });

  it("numbers new ids above every id on the slide", () => {
    const xml = slide(pic(2, "Picture 1", 0) + pic(40, "Picture 2", 20));
    const grouped = groupSlideShapes(xml, ["Picture 1", "Picture 2"], tree);
    expect(shapeTree(grouped)[0]).toMatchObject({ kind: "group", id: 41, frame: { x: 0, cx: 30 } });
  });
});

const STAGE = readFileSync(
  new URL("../../../design-pack/parts/deck-stage.html", import.meta.url),
  "utf8"
);
const STAGE_STYLE = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(STAGE)![0];
const STAGE_SCRIPT = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(STAGE)![0];

const ICON = `<svg class="abs icon" width="56" height="56" viewBox="0 0 56 56"><circle cx="28" cy="28" r="24" fill="#3a7d44"/></svg>`;

const DECK = `<!doctype html><html><head><title>Orchard plan</title>${STAGE_STYLE}
<style>
  body { margin: 0; font-family: Arial, sans-serif; }
  [data-slide] { background: #faf6ee; color: #23302a; }
  .abs { position: absolute; margin: 0; }
  .panel { left: 80px; top: 80px; width: 1000px; height: 760px; border-radius: 36px; background: #e3ebe4; }
  .panel .title { left: 40px; top: 28px; font: 700 48px/1 Arial, sans-serif; }
  .card { width: 440px; height: 280px; border-radius: 24px; background: #ffffff;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.2); }
  .card h3 { left: 28px; top: 24px; font: 700 34px/1.1 Arial, sans-serif; }
  .card p { left: 28px; top: 86px; width: 380px; font: 400 24px/1.3 Arial, sans-serif; }
  .card .icon { left: 28px; top: 200px; }
  .inner { left: 60px; top: 200px; }
  .outer { left: 1240px; top: 200px; }
  .sash { left: 200px; top: 400px; width: 560px; height: 40px; background: #c1512f; }
  .plain { margin: 160px 0 0 120px; width: 640px; height: 300px; padding: 28px; box-sizing: border-box;
    background: #ffffff; }
  .plain h2 { margin: 0; font: 700 40px/1.1 Arial, sans-serif; }
  .plain p { margin: 18px 0 0; font: 400 26px/1.3 Arial, sans-serif; }
  .plain .icon { left: 600px; top: 420px; }
  .free { left: 900px; top: 560px; }
  .tag { left: 480px; top: 380px; padding: 14px 26px; background: #23302a; color: #ffffff;
    font: 700 26px/1 Arial, sans-serif; }
</style></head><body>
<div data-deck>
  <section data-slide>
    <div class="abs panel"><h1 class="abs title">Orchard plan</h1>
      <div class="abs card inner"><h3>Apple rows</h3><p>Prune in late winter.</p>${ICON}</div></div>
    <div class="abs card outer"><h3>Pear rows</h3><p>Thin fruit in June.</p>${ICON}</div>
  </section>
  <section data-slide>
    <div class="abs sash"></div>
    <div class="plain"><h2>Cider press</h2><p>Book the shed early.</p>
      <div class="abs tag">NEW</div></div>
    ${ICON.replace("abs icon", "abs free")}
  </section>
</div>${STAGE_SCRIPT}</body></html>`;

describe.skipIf(!chromiumAvailable())("grouped pptx (Chromium)", () => {
  it("groups cards with their content, a card inside a panel as a nested group, and leaves an interleaved card loose", async () => {
    const deck = await exportEditableDeck(DECK, { title: "orchard" });
    expect(deck?.pictureSlides).toEqual([]);
    const files = unzipSync(new Uint8Array(deck!.body));

    const first = strFromU8(files["ppt/slides/slide1.xml"]!);
    const tree = shapeTree(first);
    const top = tree.filter((shape) => shape.kind === "group");
    expect(top).toHaveLength(2);
    const [panel, pears] = top as [Shape, Shape];
    expect(
      leaves([panel])
        .map((shape) => shape.text)
        .filter(Boolean)
    ).toEqual(["Orchard plan", "Apple rows", "Prune in late winter."]);
    const nested = panel.children.filter((shape) => shape.kind === "group");
    expect(nested).toHaveLength(1);
    // the card's shadow picture heads the group, its native shape sits right above it
    expect(leaves(nested).map((shape) => shape.kind)).toEqual(["pic", "sp", "sp", "sp", "pic"]);
    expect(leaves(nested).map((shape) => shape.name)).toEqual([
      "Picture 1",
      "Shape 2",
      "Text 2",
      "Text 3",
      "Picture 2"
    ]);
    expect(
      leaves([pears])
        .map((shape) => shape.text)
        .filter(Boolean)
    ).toEqual(["Pear rows", "Thin fruit in June."]);
    expect(pears.children.map((shape) => shape.kind)).toEqual(["pic", "sp", "sp", "sp", "pic"]);
    expect(groupsIn(tree)).toHaveLength(3);
    expectFramesToHold(tree);
    const ids = allIds(first);
    expect(new Set(ids).size).toBe(ids.length);

    // the plain card is split by the sash that paints between its text and its icon: it stays loose
    const second = shapeTree(strFromU8(files["ppt/slides/slide2.xml"]!));
    expect(
      leaves(second)
        .map((shape) => shape.text)
        .filter(Boolean)
    ).toEqual(["Cider press", "Book the shed early.", "NEW"]);
    expect(groupsIn(second)).toHaveLength(1);
    expect(leaves(groupsIn(second)).map((shape) => shape.text)).toContain("NEW");
    expect(
      second.filter((shape) => shape.kind === "sp" && shape.text).map((shape) => shape.text)
    ).toEqual(["Cider press", "Book the shed early."]);
    expectFramesToHold(second);
  }, 90_000);
});
