/**
 * The scripts find in page runs in each frame's isolated world. They are
 * strings, because this compilation unit has no DOM types. `COLLECT` keeps the
 * text nodes it reported in a global of the world so `MARK` can address them
 * by index; nothing in the page's DOM changes.
 */

export const HIGHLIGHT_ALL = "mokun-find";
export const HIGHLIGHT_CURRENT = "mokun-find-current";

const SHEET = `::highlight(${HIGHLIGHT_ALL}){background-color:#ffe58a;color:#000}::highlight(${HIGHLIGHT_CURRENT}){background-color:#ff9632;color:#000}`;

/**
 * Most elements one document walk visits.
 * @provenance cap
 */
export const FIND_VISITS_MAX = 400_000;

/**
 * The rendered text nodes in reading order as [text, collapses white space, block boundary before].
 * The walk follows the flat tree: open shadow roots replace their host's light children, a slot shows
 * what is assigned to it. A block boundary is any box that is not inline, and an element without
 * children that takes up room (an image, an input) or forces a line.
 */
export const COLLECT = (maxChars: number): string => `(function (maxChars, maxVisits) {
  var nodes = [], segments = [], total = 0, visits = 0, pending = false;
  var transparent = { inline: 1, contents: 1 };
  var spaceOnly = /^[ \\t\\n\\r\\f]*$/;
  function text(node, style) {
    if (style.visibility !== "visible" || !node.data) return;
    var collapse = style.whiteSpaceCollapse
      ? style.whiteSpaceCollapse === "collapse"
      : style.whiteSpace === "normal" || style.whiteSpace === "nowrap";
    if (collapse && (pending || segments.length === 0) && spaceOnly.test(node.data)) return;
    segments.push([node.data, collapse ? 1 : 0, pending ? 1 : 0]);
    nodes.push(node);
    pending = false;
    total += node.data.length;
  }
  function atomic(element) {
    if (element.localName === "br") return true;
    if (element.firstChild || element.shadowRoot) return false;
    var boxes = element.getClientRects();
    return boxes.length > 0 && boxes[0].width > 0;
  }
  function children(element) {
    if (element.localName === "slot" && element.assignedNodes) {
      var assigned = element.assignedNodes({ flatten: true });
      if (assigned.length) return assigned;
    }
    return (element.shadowRoot || element).childNodes;
  }
  function walk(node, style) {
    if (total >= maxChars || visits >= maxVisits) return;
    visits += 1;
    if (node.nodeType === 3) return text(node, style);
    if (node.nodeType !== 1) return;
    var own = getComputedStyle(node);
    if (own.display === "none" || own.contentVisibility === "hidden") return;
    var flows = transparent[own.display] === 1;
    if (!flows || atomic(node)) pending = true;
    var kids = children(node);
    for (var i = 0; i < kids.length; i += 1) walk(kids[i], own);
    if (!flows) pending = true;
  }
  try { walk(document.documentElement, getComputedStyle(document.documentElement)); } catch (error) {}
  globalThis.__mokunFindNodes = nodes;
  return segments;
})(${maxChars}, ${FIND_VISITS_MAX})`;

/** Drops this module's highlights and style sheet from the document. */
export const CLEAR_MARKS = `(function () {
  if (typeof CSS === "undefined" || !CSS.highlights) return;
  CSS.highlights.delete(${JSON.stringify(HIGHLIGHT_ALL)});
  CSS.highlights.delete(${JSON.stringify(HIGHLIGHT_CURRENT)});
  document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function (sheet) {
    return !(sheet.cssRules.length && sheet.cssRules[0].cssText.indexOf(${JSON.stringify(HIGHLIGHT_ALL)}) >= 0);
  });
})()`;

/**
 * Marks `hits` (each a list of [node, start, end]) of the collected nodes; `current` is the hit to
 * scroll to (-1 = none here). A hit that spans nodes is one range per node, because a range cannot
 * cross into a shadow tree. The document's highlight styles reach into open shadow roots.
 */
export const MARK = (
  hits: ReadonlyArray<ReadonlyArray<readonly number[]>>,
  current: number
): string =>
  `(function (hits, current) {
  ${CLEAR_MARKS};
  if (typeof CSS === "undefined" || !CSS.highlights) return false;
  var nodes = globalThis.__mokunFindNodes || [], others = new Highlight(), chosen = [];
  hits.forEach(function (pieces, index) {
    pieces.forEach(function (piece) {
      var node = nodes[piece[0]];
      if (!node || !node.isConnected) return;
      var range = new Range();
      range.setStart(node, Math.min(piece[1], node.data.length));
      range.setEnd(node, Math.min(piece[2], node.data.length));
      if (index === current) chosen.push(range); else others.add(range);
    });
  });
  var sheet = new CSSStyleSheet();
  sheet.replaceSync(${JSON.stringify(SHEET)});
  document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
  CSS.highlights.set(${JSON.stringify(HIGHLIGHT_ALL)}, others);
  if (chosen.length) {
    var now = new Highlight();
    chosen.forEach(function (range) { now.add(range); });
    CSS.highlights.set(${JSON.stringify(HIGHLIGHT_CURRENT)}, now);
    var start = chosen[0].startContainer;
    var holder = start.parentElement || (start.parentNode && start.parentNode.host);
    if (holder) holder.scrollIntoView({ block: "center", inline: "nearest" });
    var box = chosen[0].getBoundingClientRect();
    if (box.bottom < 0 || box.top > innerHeight) window.scrollBy(0, box.top - innerHeight / 2);
  }
  return true;
})(${JSON.stringify(hits)}, ${current})`;
