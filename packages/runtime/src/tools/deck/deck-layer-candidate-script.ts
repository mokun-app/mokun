/**
 * Page-script source (spliced into `deck-slide-layer-script.ts`): which elements
 * of a slide become layer units, and which unit each text box, chart and table
 * sits in. Plain JS on purpose, evaluated in the page; needs the including
 * script's style readers, constants, `pictureSlot` and `UNPAINTED_TAGS`.
 */

export const DECK_LAYER_CANDIDATE_SOURCE = String.raw`const textKeysOf = (items) => {
    const keys = {};
    for (const item of items) {
      if (item.kind !== "text") continue;
      const host = item.el.closest(TEXT_HOST);
      if (host) keys[host.getAttribute("data-mokun-text")] = Math.max(keys[host.getAttribute("data-mokun-text")] ?? -1, item.rank);
    }
    return keys;
  };

  /** Text box index → id of the own-paint unit containing its host (ids are final here). */
  const textParentsOf = (slide, ownById) => {
    const parents = {};
    for (const host of slide.querySelectorAll(TEXT_HOST)) {
      const id = enclosingOwn(host, slide, ownById, false);
      if (id !== undefined) parents[host.getAttribute("data-mokun-text")] = id;
    }
    return parents;
  };

  /** Id of the nearest own-paint unit whose element is el (unless strict) or one of its ancestors below the slide. */
  const enclosingOwn = (el, slide, ownById, strict) => {
    for (let node = strict ? el.parentElement : el; node && node !== slide; node = node.parentElement) {
      const id = ownById.get(node);
      if (id !== undefined) return id;
    }
    return undefined;
  };

  /** Paint position and enclosing card of each native object (chart or table): its drawing is that object, never a unit. A chart's own paint stays a unit; a table's belongs to it. */
  const nativesOf = (slide, items, ownById, attribute, withHost) => {
    const found = {};
    for (const host of slide.querySelectorAll("[" + attribute + "]")) {
      const ranks = items.filter((item) => (withHost || item.el !== host) && host.contains(item.el)).map((item) => item.rank);
      const parent = enclosingOwn(host, slide, ownById, false);
      found[host.getAttribute(attribute)] = {
        key: ranks.length > 0 ? Math.min(...ranks) : null,
        ...(parent === undefined ? {} : { parent })
      };
    }
    return found;
  };

  /** Layer units in document order: which elements become pictures. */
  const candidates = (slide, painting) => {
    const found = [];
    const visit = (el) => {
      if (UNPAINTED_TAGS.has(el.tagName) || cs(el).display === "none") return;
      if (el.hasAttribute(TABLE_ATTRIBUTE)) return;
      if (el.matches(PIC_PH) && cs(el).visibility === "visible") {
        const covered = painting.filter((it) => el.contains(it.el));
        if (pictureSlot(el)) found.push({ el, mode: "atomic", covered: [], picture: true, slot: true });
        else if (covered.length > 0) found.push({ el, mode: "atomic", covered, picture: true });
        return;
      }
      const chart = el.hasAttribute(CHART_ATTRIBUTE);
      if (chart || el.hasAttribute("data-mokun-text") || el.querySelector(TEXT_HOST + ", " + CHART_HOST + ", " + TABLE_HOST + ", " + PIC_PH)) {
        const own = painting.filter((it) => it.el === el && (it.kind === "box" || it.kind === "pseudo"));
        if (own.length > 0) found.push({ el, mode: "own", covered: own });
        if (!chart) for (const child of el.children) visit(child);
        return;
      }
      if (cs(el).visibility !== "visible") { for (const child of el.children) visit(child); return; }
      const covered = painting.filter((it) => el.contains(it.el));
      if (covered.length > 0) found.push({ el, mode: "atomic", covered });
    };
    for (const child of slide.children) visit(child);
    return found;
  };`;
