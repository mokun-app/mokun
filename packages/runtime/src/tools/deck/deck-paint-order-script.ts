/**
 * Page-script source (spliced into `deck-slide-layer-script.ts`): the order a
 * browser paints a slide in, as a flat list of paint items (CSS 2.1 Appendix E
 * reduced to what slides use). A stacking context paints its own background,
 * negative z-index contexts, in-flow block backgrounds, floats, inline content
 * (text, inline boxes, replaced content), positioned z-index auto / 0
 * descendants and contexts without a z-index in tree order, then positive
 * z-index contexts. Floats, inline-blocks, flex / grid items and positioned
 * z-index auto elements paint atomically (their own blocks, floats and inline
 * content together) but do not form a context: their positioned descendants and
 * the contexts below them belong to the nearest real ancestor context. The
 * whole subtree is therefore collected before anything is emitted. Not
 * modelled: the flex / grid `order` property (items paint in document order),
 * table layers (cells paint as ordinary blocks) and `display: contents`
 * parents of flex items. Plain JS on purpose, evaluated in the page; needs `cs`
 * from `deck-page-script-common.ts`.
 */
export const DECK_PAINT_ORDER_SOURCE = String.raw`
  const REPLACED_TAGS = new Set(["IMG", "CANVAS", "VIDEO", "IFRAME", "OBJECT", "EMBED", "INPUT", "TEXTAREA", "SELECT"]);
  const UNPAINTED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK", "TITLE"]);
  const FLEX_LIKE = /^(?:inline-)?(?:flex|grid)$/;
  const CONTEXT_PROPS = ["transform", "translate", "rotate", "scale", "filter", "backdropFilter", "perspective", "clipPath"];

  const makesContext = (style, parentStyle) => {
    if (style.position === "fixed" || style.position === "sticky") return true;
    const zIndexed = style.zIndex !== "auto";
    if (zIndexed && (style.position !== "static" || FLEX_LIKE.test(parentStyle.display))) return true;
    if (parseFloat(style.opacity) < 1 || style.mixBlendMode !== "normal" || style.isolation === "isolate") return true;
    if (CONTEXT_PROPS.some((prop) => style[prop] && style[prop] !== "none")) return true;
    const mask = style.maskImage || style.webkitMaskImage;
    if (mask && mask !== "none") return true;
    if (/transform|opacity|filter|perspective|clip-path|mask/.test(style.willChange)) return true;
    if (/layout|paint|strict|content/.test(style.contain)) return true;
    return !!style.containerType && style.containerType !== "normal";
  };

  const paintOrder = (slide) => {
    const items = [];
    const push = (item) => { item.rank = items.length; items.push(item); };
    const zOf = (style, parentStyle) =>
      style.zIndex !== "auto" && (style.position !== "static" || FLEX_LIKE.test(parentStyle.display))
        ? parseInt(style.zIndex, 10) || 0 : 0;

    const pseudoOf = (host, which) => {
      const style = getComputedStyle(host, which);
      const content = style.content;
      if (!content || content === "none" || content === "normal" || style.display === "none") return null;
      return { el: host, style, which };
    };

    /** A paint group: its own phases, plus (for a real context) the lists it collects for z-ordered descendants. */
    const makeNode = (member, real) => ({
      member, blocks: [], floats: [], inline: [],
      lists: real ? { neg: [], zero: [], pos: [] } : null,
      leaf: !!member.which || REPLACED_TAGS.has(member.el.tagName) || member.el instanceof SVGElement
    });

    const fill = (node, lists) => { if (!node.leaf) gather(node.member.el, node, lists); };

    const adopt = (member, real, lists, phase, z) => {
      const child = makeNode(member, real);
      phase.push({ group: child, z });
      fill(child, real ? child.lists : lists);
    };

    /** Files a member into the phase it paints in; "descend" when its children join the same group. */
    const place = (member, node, lists, parentStyle) => {
      const { el, style, which } = member;
      const real = makesContext(style, parentStyle);
      if (real || style.position !== "static") {
        const z = real ? zOf(style, parentStyle) : 0;
        adopt(member, real, lists, z < 0 ? lists.neg : z > 0 ? lists.pos : lists.zero, z);
        return null;
      }
      if (style.cssFloat !== "none") { adopt(member, false, lists, node.floats, 0); return null; }
      if (which || REPLACED_TAGS.has(el.tagName) || el instanceof SVGElement ||
        style.display.startsWith("inline-") || FLEX_LIKE.test(parentStyle.display)) {
        adopt(member, false, lists, node.inline, 0);
        return null;
      }
      if (style.display === "list-item" && style.listStyleType !== "none") node.inline.push({ item: { kind: "marker", el } });
      (style.display.startsWith("inline") ? node.inline : node.blocks).push({ item: { kind: "box", el, style } });
      return "descend";
    };

    const gather = (el, node, lists) => {
      const own = cs(el);
      const before = pseudoOf(el, "::before");
      if (before) place(before, node, lists, own);
      for (const child of el.childNodes) {
        if (child.nodeType === 3) {
          if (child.nodeValue.trim()) node.inline.push({ item: { kind: "text", node: child, el } });
          continue;
        }
        if (child.nodeType !== 1 || UNPAINTED_TAGS.has(child.tagName)) continue;
        const style = cs(child);
        if (style.display === "none") continue;
        if (style.display === "contents") { gather(child, node, lists); continue; }
        if (place({ el: child, style }, node, lists, own) === "descend") gather(child, node, lists);
      }
      const after = pseudoOf(el, "::after");
      if (after) place(after, node, lists, own);
    };

    const emit = (node) => {
      const { el, style, which } = node.member;
      push({ kind: which ? "pseudo" : "box", el, style, which });
      if (node.leaf) {
        if (!which) push({ kind: "replaced", el });
        return;
      }
      const run = (entries) => {
        for (const entry of entries) { if (entry.item) push(entry.item); else emit(entry.group); }
      };
      const byZ = (a, b) => a.z - b.z;
      if (node.lists) run(node.lists.neg.sort(byZ));
      run(node.blocks);
      run(node.floats);
      run(node.inline);
      if (node.lists) {
        run(node.lists.zero);
        run(node.lists.pos.sort(byZ));
      }
    };

    const root = makeNode({ el: slide, style: cs(slide) }, true);
    fill(root, root.lists);
    emit(root);
    return { items };
  };
`;
