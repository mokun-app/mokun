import type { PartScope, RenderEnv } from "./env.js";
import { boxOf, childMapper, placement, readXfrm, transformCss, type Mapper } from "./frame.js";
import { resolveXfrm } from "./placeholders.js";
import { renderChart } from "./chart.js";
import { frameSlot, renderPicture } from "./picture.js";
import { renderShape } from "./shape.js";
import { renderTable } from "./table.js";
import {
  EMPTY,
  at,
  attr,
  boolAttr,
  firstChild,
  localName,
  shapeChildren,
  type XmlElement
} from "./xml.js";
import { escapeAttr } from "./html.js";

/**
 * A shape tree (`p:spTree`, `p:grpSp`) as markup, in document order: every
 * child by its kind, a group as a container with its own child space.
 */

function renderGroup(group: XmlElement, mapper: Mapper, env: RenderEnv, part: PartScope): string {
  const cNvPr = at(group, "nvGrpSpPr/cNvPr");
  const xfrm = readXfrm(firstChild(group, "grpSpPr"));
  if (!xfrm || boolAttr(cNvPr, "hidden")) return "";
  const box = boxOf(mapper, xfrm);
  const inner = renderTree(group, childMapper(xfrm, box), env, part);
  if (inner === "") return "";
  if (xfrm.flipH || xfrm.flipV) env.note("group-flip: a mirrored group mirrors its text too");
  const transform = transformCss(xfrm, true);
  const name = escapeAttr(attr(cNvPr ?? EMPTY, "name") ?? "");
  return `<div data-name="${name}"${part.chrome ? " data-layout-part" : ""} style="${[...placement(box), ...(transform ? [transform] : [])].join(";")}">${inner}</div>`;
}

function renderFrame(frame: XmlElement, mapper: Mapper, env: RenderEnv, part: PartScope): string {
  const data = at(frame, "graphic/graphicData");
  const table = data ? firstChild(data, "tbl") : undefined;
  if (table) return renderTable(frame, table, mapper, env, part);
  const chart = data ? firstChild(data, "chart") : undefined;
  const chartId = chart ? attr(chart, "id") : undefined;
  if (chart && chartId) return renderChart(frame, chartId, mapper, env, part);
  const xfrm = resolveXfrm(frame, env, part.chrome);
  const uri = attr(data ?? EMPTY, "uri") ?? "";
  const name = escapeAttr(attr(at(frame, "nvGraphicFramePr/cNvPr") ?? EMPTY, "name") ?? "");
  env.note(
    `graphic-frame-skipped: ${uri.split("/").pop() || "unknown content"} becomes an image slot`
  );
  if (!xfrm) return "";
  return frameSlot(name, boxOf(mapper, xfrm), env, part);
}

/** The markup of a tree's children (the tree's own properties are not shapes). */
export function renderTree(
  tree: XmlElement,
  mapper: Mapper,
  env: RenderEnv,
  part: PartScope
): string {
  return shapeChildren(tree)
    .map((child) => {
      switch (localName(child.name)) {
        case "sp":
        case "cxnSp":
          return renderShape(child, mapper, env, part);
        case "pic":
          return renderPicture(child, mapper, env, part);
        case "grpSp":
          return renderGroup(child, mapper, env, part);
        case "graphicFrame":
          return renderFrame(child, mapper, env, part);
        default:
          return "";
      }
    })
    .join("");
}
