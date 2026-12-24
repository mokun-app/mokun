/**
 * Wraps runs of a slide's shapes in PowerPoint groups. pptxgenjs cannot write
 * `<p:grpSp>`, so the export names every picture, text box and chart
 * (`objectName` → `<p:cNvPr name>`; a native chart is a graphic frame) and this pass moves the named elements of
 * the finished slide XML into groups the tree from `deck-group-runs.ts`
 * describes. A group's child coordinate space equals the slide's, so members
 * keep their positions and the group's frame is the union of their frames. A
 * slide whose XML is not the plain sequence of named shapes the export wrote is
 * returned unchanged.
 */

import type { RunNode } from "../deck/deck-group-runs.js";

interface Frame {
  x: number;
  y: number;
  cx: number;
  cy: number;
}

interface Shape {
  xml: string;
  name: string;
  frame: Frame | null;
}

const SHAPE = /<p:(sp|pic|graphicFrame)>[\s\S]*?<\/p:\1>/g;
const SHAPE_NAME = /<p:cNvPr id="\d+" name="([^"]*)"/;
const SHAPE_FRAME = /<a:off x="(-?\d+)" y="(-?\d+)"\s*\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/;

function readShape(xml: string): Shape | null {
  const name = SHAPE_NAME.exec(xml)?.[1];
  if (name === undefined) return null;
  const frame = SHAPE_FRAME.exec(xml);
  return {
    xml,
    name,
    frame: frame
      ? { x: Number(frame[1]), y: Number(frame[2]), cx: Number(frame[3]), cy: Number(frame[4]) }
      : null
  };
}

function unionFrame(frames: readonly (Frame | null)[]): Frame | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const frame of frames) {
    if (!frame) continue;
    left = Math.min(left, frame.x);
    top = Math.min(top, frame.y);
    right = Math.max(right, frame.x + frame.cx);
    bottom = Math.max(bottom, frame.y + frame.cy);
  }
  return left <= right ? { x: left, y: top, cx: right - left, cy: bottom - top } : null;
}

function groupXml(id: number, name: string, frame: Frame, members: string): string {
  const off = `<a:off x="${frame.x}" y="${frame.y}"/>`;
  const ext = `<a:ext cx="${frame.cx}" cy="${frame.cy}"/>`;
  return (
    `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm>${off}${ext}${off.replace("a:off", "a:chOff")}${ext.replace("a:ext", "a:chExt")}</a:xfrm></p:grpSpPr>` +
    `${members}</p:grpSp>`
  );
}

/**
 * The slide XML with the tree's groups written. `names[i]` is the name of the
 * i-th shape in stack order; the tree refers to shapes by that index.
 */
export function groupSlideShapes(
  xml: string,
  names: readonly string[],
  tree: readonly RunNode[]
): string {
  const open = xml.indexOf("<p:spTree>");
  const start = open < 0 ? -1 : xml.indexOf("</p:grpSpPr>", open);
  const end = xml.lastIndexOf("</p:spTree>");
  if (start < 0 || end < start) return xml;
  const from = start + "</p:grpSpPr>".length;
  const matches = [...xml.slice(from, end).matchAll(SHAPE)];
  if (matches.map((match) => match[0]).join("") !== xml.slice(from, end)) return xml;
  const shapes = matches.map((match) => readShape(match[0]));
  if (
    shapes.length !== names.length ||
    shapes.some((shape, index) => shape?.name !== names[index])
  ) {
    return xml;
  }

  const taken = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((match) => Number(match[1]));
  let nextId = Math.max(0, ...taken) + 1;
  let groups = 0;
  const render = (nodes: readonly RunNode[]): { xml: string; frames: (Frame | null)[] } => {
    const out: string[] = [];
    const frames: (Frame | null)[] = [];
    for (const node of nodes) {
      if ("part" in node) {
        const shape = shapes[node.part]!;
        out.push(shape.xml);
        frames.push(shape.frame);
        continue;
      }
      const id = nextId++;
      const name = `Group ${++groups}`;
      const inner = render(node.members);
      const frame = unionFrame(inner.frames);
      if (!frame) {
        out.push(inner.xml);
        frames.push(...inner.frames);
        continue;
      }
      out.push(groupXml(id, name, frame, inner.xml));
      frames.push(frame);
    }
    return { xml: out.join(""), frames };
  };
  return xml.slice(0, from) + render(tree).xml + xml.slice(end);
}
