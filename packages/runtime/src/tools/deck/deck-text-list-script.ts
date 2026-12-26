/**
 * Page-script source (spliced into `deck-slide-text-script.ts`): lists. Their
 * blocks flatten into bulleted paragraphs, and a list stacked in one column
 * reads as one box. Plain JS on purpose, evaluated in the page; needs
 * `DECK_TEXT_PARAGRAPH_SOURCE`, the list tables and `inlineLevel` of the
 * including script.
 */

export const DECK_TEXT_LIST_SOURCE = String.raw`const bulletOf = (li, list) => {
    const after = getComputedStyle(li, "::before").content;
    if (after && after !== "none" && after !== "normal") return null;
    const type = cs(li).listStyleType;
    if (type === "none") return null;
    if (list.tagName === "OL" || LIST_SCHEMES[type]) {
      const start = parseInt(list.getAttribute("start") || "1", 10);
      return { kind: "number", scheme: LIST_SCHEMES[type] || "arabicPeriod", startAt: start > 1 ? start : undefined };
    }
    return { kind: "bullet", code: LIST_CODES[type] || "2022" };
  };

  /** Flatten the blocks under el into paragraphs; the first one takes the pending bullet. */
  const flatten = (el, level, out, slide, ctx, pending) => {
    let group = [];
    const flush = () => {
      if (group.length === 0) return;
      const p = paragraphOf(group, el, slide, ctx);
      group = [];
      if (!p) return;
      out.push({ p, level, bullet: pending.value });
      pending.value = null;
    };
    for (const node of el.childNodes) {
      if (node.nodeType === 3) { group.push(node); continue; }
      if (node.nodeType !== 1 || isSkipped(node)) continue;
      if (isHidden(node)) continue;
      if (inlineLevel(node)) { group.push(node); continue; }
      flush();
      if (node.tagName === "UL" || node.tagName === "OL") listItems(node, level + 1, out, slide, ctx);
      else flatten(node, level, out, slide, ctx, pending);
    }
    flush();
  };

  const listItems = (list, level, out, slide, ctx) => {
    for (const li of list.children) {
      if (li.tagName !== "LI" || isHidden(li) || isSkipped(li)) continue;
      flatten(li, level, out, slide, ctx, { value: bulletOf(li, list) });
    }
  };

  /** A list whose items stack in one column reads as one box of paragraphs. */
  const stacked = (list) => {
    const items = [...list.children].filter((li) => li.tagName === "LI" && !isHidden(li));
    if (items.length === 0) return false;
    let bottom = -Infinity;
    const left = items[0].getBoundingClientRect().left;
    return items.every((li) => {
      const r = li.getBoundingClientRect();
      const fine = Math.abs(r.left - left) < 3 && r.top >= bottom - 2;
      bottom = r.bottom;
      return fine;
    });
  };

  const listBox = (entries, list, slide, ctx) => {
    const sr = slide.getBoundingClientRect();
    const sf = ctx.scale;
    const fontPx = entries[0].p.runs[0].look.sizePx;
    const pad = (parseFloat(cs(list).paddingLeft) || 0) * sf;
    const indentPx = entries.some((e) => e.bullet) ? Math.min(80, Math.max(12, pad, fontPx * 0.9)) : 0;
    const top = entries.map((e) => {
      const natural = e.p.lines[0] ? e.p.lines[0].bottom - e.p.lines[0].top : e.p.lineHeightPx;
      return e.p.box.top - (e.p.lineHeightPx - natural) / 2;
    });
    const bottom = entries.map((e, i) => top[i] + Math.max(1, e.p.lines.length) * e.p.lineHeightPx);
    const base = entries.find((e) => e.level === 0) || entries[0];
    const textLeft = Math.min(...entries.filter((e) => e.level === base.level).map((e) => contentBox(e.p.container, sf).left));
    const left = textLeft - indentPx * (base.level + 1);
    const right = Math.max(...entries.map((e) => Math.max(contentBox(e.p.container, sf).right, e.p.box.right)));
    const paragraphs = entries.map((e, i) =>
      finishParagraph(e.p, {
        level: e.level,
        bullet: e.bullet || undefined,
        spaceBeforePx: i === 0 ? 0 : Math.max(0, top[i] - bottom[i - 1])
      })
    );
    return { x: left - sr.left, y: top[0] - sr.top, w: right - left, h: bottom[bottom.length - 1] - top[0],
      wrap: true, rtl: cs(list).direction === "rtl", indentPx, paragraphs };
  };`;
