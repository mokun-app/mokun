/**
 * Adapt an upstream HTML deck example to the Mokun deck stage
 * (`packages/runtime/design-pack/parts/deck-stage.html`) at staging time.
 *
 * Upstream decks each bring their own navigation (a 22 kB web component, a
 * horizontal track, a runtime that is not shipped …), size slides in vw / vh
 * and break their layout at viewport media queries. A staged deck must stand
 * alone and behave like every other Mokun deck, so the stager rewrites the
 * pinned file deterministically:
 *
 *  1. drop every script (and the elements the pin lists as navigation chrome) —
 *     except, when the pin's `keep` says so, the template's library scripts
 *     (`<script src>`, e.g. a pinned Chart.js) and the slice of its inline
 *     script that draws content (charts) rather than navigating;
 *  2. mark the stage (`data-deck`) and its slides (`data-slide`), and put the
 *     template's "shown" classes on every slide (the stage replays them);
 *  3. viewport units → container units and viewport width media queries →
 *     container queries, so the 1920×1080 canvas lays out like a 1920 window
 *     at any preview size;
 *  4. append the stage's style and script.
 *
 * Selectors in the pin are `tag`, `tag.class`, `tag#id` or `body` (wrap the
 * body's slides in a new stage element).
 */

const VOID_SAFE_TAG = /^[a-z][a-z0-9-]*$/;

/** `tag`, `tag.class`, `tag#id` → matcher on an opening tag's text. */
export function parseSimpleSelector(selector) {
  const m = /^([a-z][a-z0-9-]*)(?:([.#])([A-Za-z0-9_-]+))?$/.exec(selector);
  if (!m || !VOID_SAFE_TAG.test(m[1])) throw new Error(`deck stage: bad selector ${selector}`);
  const [, tag, kind, name] = m;
  return {
    tag,
    matches(openTag) {
      if (!new RegExp(`^<${tag}(?=[\\s>/])`, "i").test(openTag)) return false;
      if (!kind) return true;
      const attr = kind === "." ? "class" : "id";
      const value = new RegExp(`\\s${attr}\\s*=\\s*(["'])(.*?)\\1`, "is").exec(openTag)?.[2];
      if (value === undefined) return false;
      return kind === "." ? value.split(/\s+/).includes(name) : value === name;
    }
  };
}

/** The text with every HTML comment blanked out, offsets unchanged. */
function withoutComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, " "));
}

/** Every opening tag of `tag` with its offsets. */
function openTags(html, tag) {
  const out = [];
  const re = new RegExp(`<${tag}(?=[\\s>/])[^>]*>`, "gi");
  for (let m = re.exec(html); m; m = re.exec(html)) out.push({ start: m.index, text: m[0] });
  return out;
}

/** End offset (after the closing tag) of the element opened at `start`. */
function elementEnd(html, tag, start) {
  const re = new RegExp(`<${tag}(?=[\\s>/])[^>]*>|</${tag}\\s*>`, "gi");
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[0][1] === "/" ? -1 : 1;
    if (depth === 0) return re.lastIndex;
  }
  throw new Error(`deck stage: unclosed <${tag}> at ${start}`);
}

function addAttributes(openTag, attrs) {
  const close = openTag.endsWith("/>") ? "/>" : ">";
  return `${openTag.slice(0, -close.length)}${attrs}${close}`;
}

function addClasses(openTag, classes) {
  if (classes.length === 0) return openTag;
  const re = /\sclass\s*=\s*(["'])(.*?)\1/is;
  const m = re.exec(openTag);
  if (!m) return addAttributes(openTag, ` class="${classes.join(" ")}"`);
  const have = m[2].split(/\s+/).filter(Boolean);
  const merged = [...have, ...classes.filter((c) => !have.includes(c))].join(" ");
  return openTag.replace(re, ` class=${m[1]}${merged}${m[1]}`);
}

/** Remove elements matching `selector` (with their content). */
function dropElements(html, selector) {
  const { tag, matches } = parseSimpleSelector(selector);
  let out = html;
  for (;;) {
    const hit = openTags(out, tag).find((t) => matches(t.text));
    if (!hit) return out;
    out = out.slice(0, hit.start) + out.slice(elementEnd(out, tag, hit.start));
  }
}

const VIEWPORT_UNITS = {
  vw: "cqw",
  vh: "cqh",
  svh: "cqh",
  lvh: "cqh",
  dvh: "cqh",
  vmin: "cqmin",
  vmax: "cqmax"
};

/** Viewport units → container units in CSS text. */
export function toContainerUnits(css) {
  return css.replace(
    /(\d*\.?\d+)(vw|vh|svh|lvh|dvh|vmin|vmax)\b/g,
    (_, n, unit) => `${n}${VIEWPORT_UNITS[unit]}`
  );
}

/**
 * Viewport size media queries → container queries: on a fixed canvas the
 * window size says nothing about the slide's size. Print, motion and color
 * queries stay media queries.
 */
export function toContainerQueries(css) {
  return css.replace(/@media\s+([^{]+)\{/g, (whole, condition) => {
    const sized = /\((?:min-|max-)?(?:width|height|aspect-ratio)\b|\(orientation\b/.test(condition);
    if (!sized || /\bprint\b|prefers-|hover|pointer/.test(condition)) return whole;
    const query = condition
      .replace(/\b(?:only\s+)?screen\s+and\s+/g, "")
      .replace(/,/g, " or ")
      .trim();
    return `@container ${query} {`;
  });
}

function rewriteCss(html) {
  const css = (text) => toContainerQueries(toContainerUnits(text));
  return html
    .replace(
      /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
      (_, open, body, close) => open + css(body) + close
    )
    .replace(
      /(\sstyle\s*=\s*)(["'])(.*?)\2/gis,
      (_, lead, q, body) => `${lead}${q}${toContainerUnits(body)}${q}`
    );
}

/** The stage's `<style>` and `<script>` blocks from the authored part file. */
export function stageBlocks(stageHtml) {
  const style = /<style data-deck-stage>[\s\S]*?<\/style>/.exec(stageHtml)?.[0];
  const script = /<script data-deck-stage>[\s\S]*?<\/script>/.exec(stageHtml)?.[0];
  if (!style || !script) throw new Error("deck stage: part file lacks its style or script block");
  return { style, script };
}

/**
 * The scripts a deck keeps (`config.keep`): its library `<script src>` tags and
 * the content-drawing slice of one inline script, from the `from` marker to the
 * `to` marker (or the script's end), plus `append` (calls the dropped
 * navigation used to make).
 */
export function keptDeckScripts(html, keep) {
  if (!keep) return { head: "", body: "" };
  const libraries = keep.libraries
    ? [...html.matchAll(/<script\b[^>]*\ssrc=["'][^"']+["'][^>]*>\s*<\/script>/gi)].map((m) => m[0])
    : [];
  let code = "";
  if (keep.from) {
    const inline = [...html.matchAll(/<script\b(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)]
      .map((m) => m[1])
      .find((text) => text.includes(keep.from));
    if (inline === undefined) throw new Error(`deck stage: no inline script with ${keep.from}`);
    const start = inline.indexOf(keep.from);
    const end = keep.to ? inline.indexOf(keep.to, start) : -1;
    code = inline.slice(start, end === -1 ? undefined : end);
  }
  if (keep.append) code += `\n${keep.append}\n`;
  return {
    head: libraries.join("\n"),
    body: code.trim() ? `<script data-deck-template>\n${code.trim()}\n</script>` : ""
  };
}

/**
 * Rewrite one upstream deck example.
 *
 * @param {string} html upstream example
 * @param {{root: string, slide: string, slideClass?: string, drop?: string[], keep?: {libraries?: boolean, from?: string, to?: string, append?: string}}} config pin `deck` entry
 * @param {string} stageHtml `parts/deck-stage.html`
 * @param {string} credit one-line origin + license note
 * @returns {{ html: string, slides: number }}
 */
export function adaptDeckExample(html, config, stageHtml, credit) {
  const { style, script } = stageBlocks(stageHtml);
  const showClasses = (config.slideClass ?? "").split(/\s+/).filter(Boolean);
  const kept = keptDeckScripts(html, config.keep);
  let out = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  // The file's preamble comments describe the upstream navigation that is gone now.
  out = out.replace(/^(\s*(?:<!doctype[^>]*>)?)((?:\s*<!--[\s\S]*?-->)+)(?=\s*<html\b)/i, "$1");
  for (const selector of config.drop ?? []) out = dropElements(out, selector);

  // Stage root.
  let rootStart;
  let rootTag;
  // Markup quoted in comments (a template's usage notes) is not the document's.
  const searchable = withoutComments(out);
  if (config.root === "body") {
    const body = /<body\b[^>]*>/i.exec(searchable);
    if (!body) throw new Error("deck stage: no <body>");
    const at = body.index + body[0].length;
    const end = searchable.search(/<\/body\s*>/i);
    out = `${out.slice(0, at)}\n<div>${out.slice(at, end)}</div>\n${out.slice(end)}`;
    rootStart = at + 1;
    rootTag = "div";
  } else {
    const { tag, matches } = parseSimpleSelector(config.root);
    const hit = openTags(searchable, tag).find((t) => matches(t.text));
    if (!hit) throw new Error(`deck stage: root ${config.root} not found`);
    rootStart = hit.start;
    rootTag = tag;
  }
  const rootOpen = /^<[^>]*>/.exec(out.slice(rootStart))[0];
  const rootAttrs = ` data-deck${showClasses.length ? ` data-slide-class="${showClasses.join(" ")}"` : ""}`;
  out =
    out.slice(0, rootStart) +
    addAttributes(rootOpen, rootAttrs) +
    out.slice(rootStart + rootOpen.length);

  // Slides: matching elements that are direct children of the stage.
  const rootEnd = elementEnd(out, rootTag, rootStart);
  const { tag: slideTag, matches: isSlide } = parseSimpleSelector(config.slide);
  let inner = out.slice(rootStart, rootEnd);
  const firstClose = inner.indexOf(">") + 1;
  let slides = 0;
  let cursor = firstClose;
  let rebuilt = inner.slice(0, firstClose);
  const childRe = /<([a-z][a-z0-9-]*)(?=[\s>/])[^>]*>|<!--[\s\S]*?-->/gi;
  childRe.lastIndex = firstClose;
  for (let m = childRe.exec(inner); m; m = childRe.exec(inner)) {
    if (m[0].startsWith("<!--")) continue;
    const tag = m[1].toLowerCase();
    const end =
      /\/>$/.test(m[0]) || /^(img|br|hr|input|meta|link|source)$/.test(tag)
        ? m.index + m[0].length
        : elementEnd(inner, tag, m.index);
    rebuilt += inner.slice(cursor, m.index);
    if (tag === slideTag && isSlide(m[0])) {
      rebuilt += addClasses(addAttributes(m[0], " data-slide"), showClasses);
      rebuilt += inner.slice(m.index + m[0].length, end);
      slides++;
    } else {
      rebuilt += inner.slice(m.index, end);
    }
    cursor = end;
    childRe.lastIndex = end;
  }
  rebuilt += inner.slice(cursor);
  if (slides === 0) throw new Error(`deck stage: no ${config.slide} slides under ${config.root}`);
  out = out.slice(0, rootStart) + rebuilt + out.slice(rootEnd);

  out = rewriteCss(out);
  // Function replacements: inserted code may contain `$` patterns.
  out = out.replace(/<\/head\s*>/i, () => `${kept.head ? `${kept.head}\n` : ""}${style}\n</head>`);
  out = out.replace(/<\/body\s*>/i, () => `${script}\n${kept.body ? `${kept.body}\n` : ""}</body>`);
  out = out.replace(/^(\s*<!doctype[^>]*>)?/i, (doctype) => `${doctype}\n<!-- ${credit} -->`);
  return { html: out, slides };
}
