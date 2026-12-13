/**
 * Page-script source shared by the deck export scripts that run in the
 * rendered deck (`deck-slide-text-script.ts`, `deck-slide-layer-script.ts`,
 * `deck-chart-script.ts`, `deck-table-script.ts`): one cached computed-style
 * reader and one CSS-color parser, and the test for a native object a frame
 * cannot follow. Plain JS on purpose, evaluated in the page.
 */
export const DECK_PAGE_STYLE_SOURCE = String.raw`
  const styles = new Map();
  const cs = (el) => {
    let style = styles.get(el);
    if (!style) { style = getComputedStyle(el); styles.set(el, style); }
    return style;
  };
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = colorCanvas.height = 1;
  const colorContext = colorCanvas.getContext("2d", { willReadFrequently: true });
  const colors = new Map();
  const color = (value) => {
    let found = colors.get(value);
    if (!found) {
      colorContext.clearRect(0, 0, 1, 1);
      colorContext.fillStyle = "#000";
      colorContext.fillStyle = value;
      colorContext.fillRect(0, 0, 1, 1);
      const d = colorContext.getImageData(0, 0, 1, 1).data;
      const hex = [d[0], d[1], d[2]].map((n) => n.toString(16).padStart(2, "0")).join("").toUpperCase();
      found = { hex, a: d[3] / 255 };
      colors.set(value, found);
    }
    return found;
  };
  // The family PowerPoint is told to use: the first named one, a generic mapped to its usual system face.
  const GENERIC = { "sans-serif": "Arial", serif: "Times New Roman", monospace: "Courier New",
    cursive: "Comic Sans MS", fantasy: "Impact" };
  const SYSTEM_ALIAS = /^(?:-apple-system|blinkmacsystemfont|system-ui|ui-[a-z-]+|emoji|math|fangsong)$/i;
  const family = (value) => {
    for (const part of value.split(",")) {
      const name = part.trim().replace(/^["']|["']$/g, "");
      if (!name || SYSTEM_ALIAS.test(name)) continue;
      return GENERIC[name.toLowerCase()] || name;
    }
    return "Arial";
  };
`;

/**
 * `unfit(host, slide)`: translucency, a filter or a rotation / skew anywhere
 * between the slide and the element, so a native chart or table frame would not
 * match what the page shows. Needs `cs` from {@link DECK_PAGE_STYLE_SOURCE}.
 */
export const DECK_UNFIT_SOURCE = String.raw`
  const unfit = (host, slide) => {
    for (let node = host; node && node !== slide; node = node.parentElement) {
      const style = cs(node);
      if (parseFloat(style.opacity) < 0.99) return true;
      if (style.filter && style.filter !== "none") return true;
      if (style.transform && style.transform !== "none") {
        const v = (style.transform.match(/-?[\d.e-]+/g) || []).map(Number);
        const skewed = style.transform.startsWith("matrix3d")
          ? Math.abs(v[1]) > 1e-3 || Math.abs(v[2]) > 1e-3 || Math.abs(v[4]) > 1e-3 || Math.abs(v[8]) > 1e-3
          : Math.abs(v[1]) > 1e-3 || Math.abs(v[2]) > 1e-3;
        if (skewed) return true;
      }
    }
    return false;
  };
`;
