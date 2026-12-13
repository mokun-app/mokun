/**
 * The prototype shell of the Design tab (`parts/prototype-shell/`): one device-frame style, one
 * stylesheet and one script that every interactive phone prototype runs on — the way every deck
 * runs on the deck stage. The authored pages (the starter part and the authored templates) carry
 * two markers; the stager inlines the shell there, so the shell exists once in the source and a
 * page never drifts from it.
 *
 *   <!--mokun:prototype-shell-->      in <head>: the iPhone frame style + the shell stylesheet
 *   <!--mokun:prototype-shell-js-->   at the end of <body>, before the page's own script
 *
 * Authored templates (`skills/<skill>/templates/<id>/{GUIDE.md,example.html}` that the upstream
 * pin does not list) are discovered here too, so the catalog and the stager need no second list.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export const SHELL_DIR = "parts/prototype-shell";
export const SHELL_STYLE_MARKER = "<!--mokun:prototype-shell-->";
export const SHELL_SCRIPT_MARKER = "<!--mokun:prototype-shell-js-->";
const FRAMES_PART = "parts/device-frames.html";
const COMPOSED_ATTRIBUTE = "data-mokun-shell";
/** Appended to a prototype template's entry in the skill's template list (the runtime's list says the same). */
export const PROTOTYPE_TEMPLATE_NOTE = "[multi-screen clickable prototype]";

/**
 * The iPhone frame's style blocks (the shared one and the iPhone's) out of `device-frames.html`:
 * the shell runs inside that frame, so it takes its CSS from the one place that draws it.
 */
export function iphoneFrameCss(framesHtml) {
  const blocks = [];
  for (const heading of ["Shared", "iPhone"]) {
    const match = new RegExp(
      `<!--\\s*─+\\s*${heading}\\b[^>]*-->\\s*<style>([\\s\\S]*?)</style>`
    ).exec(framesHtml);
    if (!match) throw new Error(`prototype shell: no "${heading}" style in ${FRAMES_PART}`);
    blocks.push(match[1].trim());
  }
  return blocks.join("\n");
}

/** The shell sources of the authored pack: frame style, stylesheet, scripts in file order. */
export function readPrototypeShell(authored) {
  const dir = path.join(authored, SHELL_DIR);
  const scripts = readdirSync(dir)
    .filter((file) => file.endsWith(".js"))
    .sort();
  if (scripts.length === 0) throw new Error(`prototype shell: no scripts in ${SHELL_DIR}`);
  return {
    frameCss: iphoneFrameCss(readFileSync(path.join(authored, FRAMES_PART), "utf8")),
    css: readFileSync(path.join(dir, "shell.css"), "utf8").trim(),
    js: scripts.map((file) => readFileSync(path.join(dir, file), "utf8").trim()).join("\n\n")
  };
}

/** Whether a page asks for the shell. */
export function usesPrototypeShell(html) {
  return html.includes(SHELL_STYLE_MARKER) || html.includes(SHELL_SCRIPT_MARKER);
}

/** Whether a staged page carries the composed shell — the catalog's `prototype` fact. */
export function isComposedPrototypePage(html) {
  return html.includes(`<style ${COMPOSED_ATTRIBUTE}`);
}

/**
 * The skill's template list (`- \`templates/<id>\` — …`) with the prototype note on the entries of
 * `prototypeIds`, so the list says which templates are multi-screen from the same fact as the catalog.
 */
export function markPrototypeTemplates(skillText, prototypeIds) {
  return skillText.replace(/^- `templates\/([^`]+)` — .*$/gm, (line, id) =>
    prototypeIds.has(id) && !line.endsWith(PROTOTYPE_TEMPLATE_NOTE)
      ? `${line} ${PROTOTYPE_TEMPLATE_NOTE}`
      : line
  );
}

/**
 * A page with the shell inlined at its markers; a page with only one marker is a mistake. The device
 * frame is viewer chrome (the template token contract skips it), the shell stylesheet is page content.
 */
export function composePrototypePage(html, shell, name = "page") {
  if (!html.includes(SHELL_STYLE_MARKER) || !html.includes(SHELL_SCRIPT_MARKER)) {
    throw new Error(`prototype shell: ${name} needs both markers`);
  }
  return html
    .replace(
      SHELL_STYLE_MARKER,
      () =>
        `<style ${COMPOSED_ATTRIBUTE} data-mokun-chrome>\n${shell.frameCss}\n</style>\n<style ${COMPOSED_ATTRIBUTE}>\n${shell.css}\n</style>`
    )
    .replace(SHELL_SCRIPT_MARKER, () => `<script ${COMPOSED_ATTRIBUTE}>\n${shell.js}\n</script>`);
}

/**
 * Templates written in the pack rather than pinned from upstream: a template folder with a
 * `GUIDE.md` and an `example.html`. `skillTypes` maps a skill dir to its output type.
 */
export function readAuthoredTemplates(authored, skillTypes, pinnedKeys = new Set()) {
  const root = path.join(authored, "skills");
  const out = [];
  for (const skill of existsSync(root) ? readdirSync(root) : []) {
    const dir = path.join(root, skill, "templates");
    if (!existsSync(dir)) continue;
    for (const id of readdirSync(dir).sort()) {
      if (!existsSync(path.join(dir, id, "example.html"))) continue;
      if (pinnedKeys.has(`${skill}/${id}`)) {
        throw new Error(`design pack: authored template ${skill}/${id} shadows a pinned one`);
      }
      if (!existsSync(path.join(dir, id, "GUIDE.md"))) {
        throw new Error(`design pack: authored template ${skill}/${id} has no GUIDE.md`);
      }
      const outputType = skillTypes[skill];
      if (!outputType) throw new Error(`design pack: unknown skill ${skill}`);
      out.push({ id, skill, outputType, source: "mokun" });
    }
  }
  return out;
}
