/**
 * Page-script source (spliced into `deck-slide-text-script.ts`): the runs of one
 * text container, each with the look the page renders it in, white space
 * collapsed as the browser does. Plain JS on purpose, evaluated in the page;
 * needs the including script's style readers, `chainOf`, `isSkipped` and
 * `isHidden`.
 */

export const DECK_TEXT_RUN_SOURCE = String.raw`const transformCase = (text, mode) => {
    if (mode === "uppercase") return text.toUpperCase();
    if (mode === "lowercase") return text.toLowerCase();
    if (mode === "capitalize") return text.replace(/(^|\s)(\S)/gu, (m, lead, ch) => lead + ch.toUpperCase());
    return text;
  };

  /** Decoration lines from el up to (and including) the container. */
  const decorated = (el, container, line) => {
    for (let node = el; node; node = node.parentElement) {
      if (cs(node).textDecorationLine.includes(line)) return true;
      if (node === container) break;
    }
    return false;
  };

  /** The element from el up to the slide that clips its background to the glyphs: the gradient shows through them. */
  const clipHost = (el, slide) => {
    for (let node = el; node && node !== slide; node = node.parentElement) {
      const style = cs(node);
      if (style.backgroundClip === "text" || style.webkitBackgroundClip === "text") return node;
    }
    return null;
  };

  /** The look of text in el; "invisible" for text nobody sees, null for text that is not plain text (icon fonts). */
  const runStyle = (el, container, slide, ctx) => {
    const style = cs(el);
    const chain = chainOf(el, slide);
    if (ICON_FONT.test(style.fontFamily)) return null;
    let fill = color(style.webkitTextFillColor || style.color);
    let gradient;
    if (fill.a < 0.02) {
      const host = clipHost(el, slide);
      if (!host) return "invisible";
      const image = cs(host).backgroundImage;
      gradient = parseLinearGradient(image, host.offsetWidth, host.offsetHeight) || undefined;
      const token = image.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}/i);
      fill = gradient ? { hex: gradient.stops[0].color, a: 1 } : token ? color(token[0]) : { hex: "000000", a: 1 };
      ctx.clip.add(host);
    }
    const sf = ctx.scale;
    return {
      font: family(style.fontFamily),
      sizePx: (parseFloat(style.fontSize) || 16) * sf,
      bold: (parseInt(style.fontWeight, 10) || 400) >= 600,
      weight: parseInt(style.fontWeight, 10) || 400,
      italic: style.fontStyle === "italic" || style.fontStyle === "oblique",
      underline: decorated(el, container, "underline"),
      strike: decorated(el, container, "line-through"),
      shift: style.verticalAlign === "super" ? "super" : style.verticalAlign === "sub" ? "sub" : undefined,
      color: fill.hex,
      alpha: Math.max(0, Math.min(1, fill.a * chain.opacity)),
      gradient,
      spacingPx: (style.letterSpacing === "normal" ? 0 : parseFloat(style.letterSpacing) || 0) * sf,
      link: linkOf(el)
    };
  };

  /** Raw text pieces of a node group in document order; null when a piece cannot be placed. */
  const gather = (nodes, container, slide, ctx) => {
    const out = [];
    let ok = true;
    const visit = (node) => {
      if (!ok) return;
      if (node.nodeType === 3) {
        const parent = node.parentElement;
        if (!parent || !node.nodeValue) return;
        if (PRIVATE_USE.test(node.nodeValue)) { ok = false; return; }
        const style = cs(parent);
        const text = transformCase(node.nodeValue, style.textTransform);
        const look = runStyle(parent, container, slide, ctx);
        if (look === "invisible" || !text) return;
        if (!look) { ok = false; return; }
        out.push({ text, look });
        return;
      }
      if (node.nodeType !== 1) return;
      if (node.tagName === "BR") { out.push({ br: true }); return; }
      if (node.tagName === "WBR" || isSkipped(node) || isHidden(node)) return;
      for (const child of node.childNodes) visit(child);
    };
    for (const node of nodes) visit(node);
    return ok ? out : null;
  };

  /** White space collapsed the way the container renders it, runs merged. */
  const buildRuns = (pieces, container) => {
    const white = cs(container).whiteSpace;
    const keep = white === "pre" || white === "pre-wrap" || white === "break-spaces";
    const keepBreaks = keep || white === "pre-line";
    const runs = [];
    let pendingBreak = false;
    let atLineStart = true;
    const push = (text, look) => {
      const last = runs[runs.length - 1];
      const same = last && !pendingBreak && JSON.stringify(last.look) === JSON.stringify(look);
      if (same) last.text += text;
      else runs.push({ text, look, breakBefore: pendingBreak && runs.length > 0 });
      pendingBreak = false;
      atLineStart = false;
    };
    for (const piece of pieces) {
      if (piece.br) { pendingBreak = true; atLineStart = true; continue; }
      let text = piece.text;
      const lines = keepBreaks ? text.split(/\r?\n/) : [text];
      lines.forEach((line, index) => {
        if (index > 0) { pendingBreak = true; atLineStart = true; }
        let value = keep ? line : line.replace(/[ \t\f\r\n]+/g, " ");
        if (!keep && atLineStart) value = value.replace(/^ /, "");
        else if (!keep && runs.length > 0 && !pendingBreak && /^ /.test(value) && /\s$/.test(runs[runs.length - 1].text)) value = value.slice(1);
        if (value) push(value, piece.look);
      });
    }
    if (!keep) {
      for (let i = runs.length - 1; i >= 0; i--) {
        if (runs[i].breakBefore) break;
        runs[i].text = runs[i].text.replace(/ +$/, "");
        if (runs[i].text) break;
      }
      const cleaned = runs.filter((run) => run.text !== "");
      return cleaned;
    }
    return runs;
  };`;
