/**
 * Page-script source (spliced into `deck-slide-text-script.ts`): the geometry of
 * one paragraph and the text box a lone paragraph becomes. Plain JS on purpose,
 * evaluated in the page; needs `DECK_TEXT_RUN_SOURCE` and the including
 * script's style readers and `chainOf`.
 */

export const DECK_TEXT_PARAGRAPH_SOURCE = String.raw`const union = (rects) => {
    let box = null;
    for (const r of rects) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      box = box
        ? { left: Math.min(box.left, r.left), top: Math.min(box.top, r.top),
            right: Math.max(box.right, r.right), bottom: Math.max(box.bottom, r.bottom) }
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    return box;
  };

  const lineRects = (rects) => {
    const sorted = [...rects].filter((r) => r.width > 0.5 && r.height > 0.5).sort((a, b) => a.top - b.top);
    const lines = [];
    for (const r of sorted) {
      const line = lines[lines.length - 1];
      if (line && r.top < line.bottom - 0.3 * (line.bottom - line.top)) {
        line.bottom = Math.max(line.bottom, r.bottom);
        line.top = Math.min(line.top, r.top);
      } else lines.push({ top: r.top, bottom: r.bottom });
    }
    return lines;
  };

  const alignOf = (style) => {
    const rtl = style.direction === "rtl";
    switch (style.textAlign) {
      case "center": return "center";
      case "right": return "right";
      case "left": return "left";
      case "justify": return "justify";
      case "end": return rtl ? "left" : "right";
      default: return rtl ? "right" : "left";
    }
  };

  const truncated = (style) =>
    (style.webkitLineClamp && style.webkitLineClamp !== "none") || style.textOverflow === "ellipsis";

  /** One paragraph from a node group inside container; null when nothing places. */
  const paragraphOf = (nodes, container, slide, ctx) => {
    const style = cs(container);
    if (truncated(style) || chainOf(container, slide).rotated || chainOf(container, slide).opacity < 0.02) return null;
    const local = { scale: ctx.scale, clip: new Set() };
    const pieces = gather(nodes, container, slide, local);
    if (!pieces) return null;
    const runs = buildRuns(pieces, container);
    if (!runs.some((run) => run.text.trim())) return null;
    const range = document.createRange();
    range.setStartBefore(nodes[0]);
    range.setEndAfter(nodes[nodes.length - 1]);
    const rects = [...range.getClientRects()];
    const box = union(rects);
    if (!box) return null;
    const sr = slide.getBoundingClientRect();
    const cx = (box.left + box.right) / 2;
    const cy = (box.top + box.bottom) / 2;
    if (cx < sr.left || cx > sr.right || cy < sr.top || cy > sr.bottom) return null;
    const sf = local.scale;
    for (const el of local.clip) ctx.clip.add(el);
    const first = runs[0].look;
    const lh = style.lineHeight === "normal" ? first.sizePx * 1.2 : (parseFloat(style.lineHeight) || first.sizePx * 1.2) * sf;
    const lines = lineRects(rects);
    return { runs, box, lines, lineHeightPx: lh, style, container };
  };

  const contentBox = (el, sf) => {
    const r = el.getBoundingClientRect();
    const s = cs(el);
    const left = r.left + (parseFloat(s.borderLeftWidth) + parseFloat(s.paddingLeft)) * sf;
    const right = r.right - (parseFloat(s.borderRightWidth) + parseFloat(s.paddingRight)) * sf;
    return { left, right };
  };

  const scaleOf = (el) => {
    const r = el.getBoundingClientRect();
    return el.offsetWidth > 0 && r.width > 0 ? r.width / el.offsetWidth : 1;
  };

  const finishParagraph = (p, extra) => ({
    runs: p.runs.map((run) => ({ text: run.text, breakBefore: run.breakBefore || undefined, ...run.look })),
    align: alignOf(p.style),
    lineHeightPx: p.lineHeightPx,
    spaceBeforePx: 0,
    level: 0,
    ...extra
  });

  /** A lone text container → one text box. */
  const singleBox = (p, slide, ctx) => {
    const sr = slide.getBoundingClientRect();
    const sf = ctx.scale;
    const lines = Math.max(1, p.lines.length);
    const naturalH = (p.lines[0] ? p.lines[0].bottom - p.lines[0].top : p.lineHeightPx);
    const top = p.box.top - (p.lineHeightPx - naturalH) / 2;
    const content = contentBox(p.container, sf);
    const paragraph = finishParagraph(p, {});
    let x, w;
    if (lines === 1) {
      const width = (p.box.right - p.box.left) * 1.04 + 2;
      if (paragraph.align === "center") x = (p.box.left + p.box.right) / 2 - width / 2;
      else if (paragraph.align === "right") x = p.box.right - width;
      else x = p.box.left;
      w = width;
    } else {
      x = Math.min(content.left, p.box.left);
      w = Math.max(content.right, p.box.right) - x;
    }
    return {
      x: x - sr.left, y: top - sr.top, w, h: lines * p.lineHeightPx, wrap: lines > 1,
      rtl: cs(p.container).direction === "rtl", indentPx: 0, paragraphs: [paragraph]
    };
  };`;
