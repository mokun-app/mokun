/**
 * Which CSS declarations paint a failing element: the page-side half of the contrast audit's
 * attribution. The text color comes from the nearest ancestor-or-self that declares `color`,
 * the ground from the nearest one that paints a background; among the rules matching that
 * node the one with the highest selector specificity (later wins a tie) is taken. Private
 * tokens (`var(--ink)`) are shown with the root declaration they stand for. Approximate:
 * `!important` and layer order are not modelled, which the staged pages do not use for colors.
 */

import { COLOR_ROLES } from "./design-pack-contrast-report.mjs";

/** Page-side script: for each element path, the winning `color` and background declarations. */
export function attributeScript(paths) {
  return `((paths) => {
  const ROLES = new Set(${JSON.stringify(COLOR_ROLES)});
  const rulesOf = (sheetRules, out = []) => {
    for (const r of sheetRules) {
      if (r.selectorText) out.push(r);
      else if (r.cssRules) rulesOf(r.cssRules, out);
    }
    return out;
  };
  const rules = [];
  for (const sheet of document.styleSheets) {
    try { rulesOf(sheet.cssRules, rules); } catch {}
  }
  const specificity = (sel) => {
    const bare = sel.replace(/:where\\([^)]*\\)/g, "");
    const ids = (bare.match(/#[\\w-]+/g) ?? []).length;
    const classes = (bare.match(/\\.[\\w-]+|\\[[^\\]]*\\]|:(?!:)[\\w-]+/g) ?? []).length;
    const tags = (bare.replace(/[.#:[][^\\s>+~.#:[]*/g, " ").match(/(^|[\\s>+~])[a-zA-Z][\\w-]*/g) ?? []).length;
    return ids * 10000 + classes * 100 + tags;
  };
  const parts = (selectorText) => selectorText.split(/,(?![^(]*\\))/).map((s) => s.trim());
  const winner = (node, props) => {
    let best = null;
    rules.forEach((rule, order) => {
      for (const part of parts(rule.selectorText)) {
        let hit = false;
        try { hit = node.matches(part); } catch {}
        if (!hit) continue;
        for (const prop of props) {
          const value = rule.style.getPropertyValue(prop);
          const spec = specificity(part);
          if (value && (!best || spec > best.spec || (spec === best.spec && order >= best.order)))
            best = { selector: part, value, spec, order };
        }
      }
    });
    const inline = node.getAttribute("style");
    if (inline) {
      const m = new RegExp("(?:^|;)\\\\s*(" + props.join("|") + ")\\\\s*:([^;]+)", "i").exec(inline);
      if (m) best = { selector: "style=", value: m[2].trim(), spec: 1e9, order: 0 };
    }
    return best;
  };
  const rootDecl = (name) => {
    for (const rule of rules) {
      if (!/(^|[\\s,])(:root|html)\\b/.test(rule.selectorText)) continue;
      const value = rule.style.getPropertyValue(name);
      if (value) return value.trim();
    }
    return null;
  };
  const expand = (value, depth = 0) =>
    depth > 3 ? value : value.replace(/var\\((--[\\w-]+)[^)]*\\)/g, (whole, name) => {
      if (ROLES.has(name.slice(2))) return whole;
      const inner = rootDecl(name);
      return inner ? name + "[" + expand(inner, depth + 1) + "]" : whole;
    });
  const nameOf = (el) => el.tagName.toLowerCase() + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\\s+/)[0] : "");
  const resolve = (path) => {
    let el = document.body;
    for (const seg of path.split(" > ")) {
      const m = /:nth-child\\((\\d+)\\)$/.exec(seg);
      el = el && m ? el.children[Number(m[1]) - 1] : null;
    }
    return el;
  };
  return paths.map((path) => {
    const el = resolve(path);
    if (!el) return { path };
    let fgNode = el;
    let fg = winner(fgNode, ["color"]);
    while (!fg && fgNode.parentElement) { fgNode = fgNode.parentElement; fg = winner(fgNode, ["color"]); }
    let bgNode = el;
    let bg = null;
    while (bgNode) {
      if (getComputedStyle(bgNode).backgroundColor !== "rgba(0, 0, 0, 0)") {
        bg = winner(bgNode, ["background-color", "background"]);
        if (bg) break;
      }
      bgNode = bgNode.parentElement;
    }
    let opacity = 1;
    for (let node = el; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity);
    const alpha = /^rgba\\(.*,\\s*([\\d.]+)\\)$/.exec(getComputedStyle(el).color);
    return {
      path,
      faded: opacity < 0.99 || (alpha ? Number(alpha[1]) < 0.99 : /\\/\\s*[\\d.]+%?\\s*\\)/.test(getComputedStyle(el).color)),
      fgDecl: fg ? expand(fg.value) : null, fgSelector: fg ? fg.selector : null,
      bgDecl: bg ? expand(bg.value) : null, bgSelector: bg ? bg.selector : null,
      bgOwner: bg && bgNode ? nameOf(bgNode) : null
    };
  });
})(${JSON.stringify(paths)})`;
}
