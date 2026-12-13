/**
 * The template token contract (`packages/runtime/design-pack/README.md`): a template page links a
 * design system's `tokens.css` and takes its colors and fonts mechanically, because the page's
 * own defaults sit in `@layer defaults` and every color and font it paints with is a role
 * (`var(--accent)`, `var(--font-display)`) the system defines.
 *
 * An upstream example is never edited; its `roles.json` says which literal is which role and the
 * stager rewrites the staged page (`bindTemplateRoles`). `templateRoleFindings` checks any staged
 * page against the contract.
 *
 *   node scripts/design-pack-template-roles.mjs propose <stageDir> <skill>/<id>
 *   node scripts/design-pack-template-roles.mjs check <stageDir> [<skill>/<id>]
 */

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  bindStyleAttributes,
  bindStyleBlocks,
  defaultsBlock,
  sectionRoles,
  usedFontDefaults
} from "./design-pack-template-bind.mjs";
import {
  CHROME_ATTRIBUTE,
  localScripts,
  localStylesheets,
  scanPage
} from "./design-pack-page-scan.mjs";
import {
  bindScriptColors,
  resolverEdit,
  scriptSources,
  withResolver
} from "./design-pack-script-bind.mjs";
import { applyEdits, pageElements, parseCss } from "./design-pack-css.mjs";
import {
  COLOR_ROLES,
  FONT_ROLES,
  RADIUS_ROLES,
  ROLE_NAMES
} from "./design-pack-template-schema.mjs";
import {
  assertContextsUsed,
  assertTokensDeclared,
  attributeContexts,
  privateColorTable,
  rulesSetting
} from "./design-pack-template-contexts.mjs";
import { elementsByStart } from "./design-pack-selector-match.mjs";
import { withPageBackground } from "./design-pack-page-background.mjs";
import { withPageLinks } from "./design-pack-page-links.mjs";
import { readAuthoredRoles, readTemplateRoles } from "./design-pack-roles-file.mjs";

import { templateRoleFindings } from "./design-pack-template-findings.mjs";

export { readAuthoredRoles, readTemplateRoles, templateRoleFindings };

export { COLOR_ROLES, FONT_ROLES, RADIUS_ROLES, ROLE_NAMES };

/** A source page may not claim to be viewer chrome: only the stager composes such blocks. */
export function chromeInSource(html) {
  return scanPage(html).tags.some((tag) => tag.chrome);
}

/** The composed deck stage style is viewer chrome; sources carry the plain block. */
export function markChromeBlocks(html) {
  return html.replace(/<style data-deck-stage>/g, `<style data-deck-stage ${CHROME_ATTRIBUTE}>`);
}

/**
 * The page with its literals replaced by roles (see the module comment): colors and font
 * families by `roles`, custom properties of the root rules into `@layer defaults`, the defaults
 * the literals stand for added, section themes pointed at root snapshots. `sheets` (href → CSS)
 * are the local stylesheets the page links: they are bound with the page's own styles, in
 * document order, and come back rewritten.
 *
 * @returns {{ html: string, sheets: Map<string, string> }}
 */
export function bindTemplatePage(html, roles, name = "template", sheets = new Map()) {
  const { styles, tags, scripts } = scanPage(html);
  const page = pageElements(tags);
  const sources = styleSources(styles, tags, sheets);
  assertTokensDeclared(roles, sources, tags, name);
  const onElements = attributeContexts(html, tags, roles.contexts);
  let elements = null;
  const state = {
    roles,
    page,
    name,
    orphans: new Map(),
    fontOrphans: new Map(),
    snapshots: new Set(),
    sectionRoles: sectionRoles(sources, page),
    base: new Set(),
    rootDecls: new Map(),
    roleUses: new Map(),
    privateColors: privateColorTable(sources, page),
    contextsUsed: new Set(),
    attributeContexts: onElements.byTag,
    attributeKeys: onElements.keys,
    pickDefaults: new Set(),
    usesSwitch: false,
    elementAt: (start) => (elements ??= elementsByStart(html)).get(start),
    rulesSetting: (prop) => rulesSetting(sources, page, prop)
  };
  const edits = [
    ...sources
      .filter((s) => !s.chrome)
      .flatMap((s) => bindStyleBlocks(s, state).map((edit) => ({ ...edit, file: s.file }))),
    ...tags.filter((t) => !t.chrome).flatMap((t) => bindStyleAttributes(t, state))
  ];
  assertContextsUsed(state, sources, page);
  const script = bindScriptColors(scriptSources(html, scripts, tags, sheets), state);
  edits.push(...script.edits);
  if (script.resolver) edits.push(resolverEdit(tags, html));
  const block = defaultsBlock(state);
  if (block) edits.push(insertDefaults(html, sources, block));
  const last = sources.findLast((s) => !s.chrome);
  const used = usedFontDefaults(state);
  const append = (text) => edits.push({ start: last.end, end: last.end, text, file: last.file });
  if (used && last) append(`\n${used}\n`);
  if (roles.displaySelectors.length > 0 && last) {
    append(`\n${roles.displaySelectors.join(",")}{font-family:var(--font-display)}\n`);
  }
  const boundSheets = new Map();
  for (const [href, css] of sheets) {
    boundSheets.set(
      href,
      applyEdits(
        css,
        edits.filter((e) => e.file === href)
      )
    );
  }
  return {
    html: applyEdits(
      html,
      edits.filter((e) => !e.file)
    ),
    sheets: boundSheets
  };
}

/** `bindTemplatePage` for a page without linked stylesheets. */
export const bindTemplateRoles = (html, roles, name) => bindTemplatePage(html, roles, name).html;

/**
 * The style sources of a page in document order: its `<style>` blocks and the local stylesheets
 * it links (`file`: the href, text offsets relative to that file).
 */
function styleSources(styles, tags, sheets) {
  const seen = new Set();
  const linked = localStylesheets(tags)
    .filter(({ href }) => sheets.has(href) && !seen.has(href) && seen.add(href))
    .map(({ tag, href }) => {
      const text = sheets.get(href);
      return {
        text,
        start: 0,
        end: text.length,
        chrome: false,
        tag: { attrs: [] },
        file: href,
        at: tag.start
      };
    });
  return [...styles.map((s) => ({ ...s, file: null, at: s.start })), ...linked].sort(
    (a, b) => a.at - b.at
  );
}

function insertDefaults(html, sources, block) {
  const target = sources.find((s) => !s.chrome);
  if (target) {
    // `@import` and `@charset` have to stay the first statements of the sheet.
    const leading = parseCss(target.text).filter((item, i, all) =>
      all.slice(0, i + 1).every((x) => x.kind === "statement")
    );
    const at = target.start + (leading.length > 0 ? leading.at(-1).end + 1 : 0);
    return { start: at, end: at, text: `\n${block}\n`, file: target.file };
  }
  const head = html.search(/<\/head\s*>/i);
  const at = head >= 0 ? head : 0;
  return { start: at, end: at, text: `<style>\n${block}\n</style>\n`, file: null };
}

/** Output types whose pages cannot link a stylesheet (mirrors `NO_STYLESHEET_OUTPUT_TYPES` in the runtime). */
export const NO_STYLESHEET_OUTPUT_TYPES = new Set(["html_email"]);

/** A source example may not carry the chrome attribute: only the stager marks blocks it composes. */
export function assertNoChromeInSource(html, name) {
  if (chromeInSource(html)) throw new Error(`design pack: ${name} carries ${CHROME_ATTRIBUTE}`);
}

/** The local stylesheets an example links, read from its staged folder: href → CSS. */
export function readLinkedSheets(html, dir) {
  return readLinked(
    localStylesheets(scanPage(html).tags).map(({ href }) => href),
    dir
  );
}

/** The local scripts an example loads, read from its staged folder: src → JavaScript. */
export function readLinkedScripts(html, dir) {
  return readLinked(
    localScripts(scanPage(html).tags).map(({ src }) => src),
    dir
  );
}

function readLinked(paths, dir) {
  const files = new Map();
  for (const href of paths) {
    const file = path.join(dir, href);
    if (existsSync(file)) files.set(href, readFileSync(file, "utf8"));
  }
  return files;
}

/**
 * Finish the staged examples: composed chrome blocks marked, then bound to their `roles.json`
 * together with the local stylesheets they link (rewritten in place). `templates`: `{ id,
 * outputType }`; `outputSkills`: output type → skill. `drafts` (a folder of
 * `<skill>/<id>.json`) stands in for the authored `roles.json` of the templates it holds, so a
 * draft can be staged and checked without putting it into the shared source tree.
 */
export function bindStagedTemplates(dest, authored, templates, outputSkills, drafts = null) {
  for (const template of templates) {
    const skill = outputSkills[template.outputType];
    const folder = path.join("skills", skill, "templates", template.id);
    const example = path.join(dest, folder, "example.html");
    if (!existsSync(example)) continue;
    const marked = markChromeBlocks(readFileSync(example, "utf8"));
    const draft = drafts ? path.join(drafts, skill, `${template.id}.json`) : null;
    const rolesFile =
      draft && existsSync(draft) ? draft : path.join(authored, folder, "roles.json");
    const canvas = (html, sheets) =>
      NO_STYLESHEET_OUTPUT_TYPES.has(template.outputType)
        ? html
        : withPageLinks(withPageBackground(html, sheets));
    if (!existsSync(rolesFile)) {
      const sheets = [...readLinkedSheets(marked, path.dirname(example)).values()];
      writeFileSync(example, canvas(withResolver(marked), sheets));
      continue;
    }
    const name = `${skill}/${template.id}`;
    const roles = readTemplateRoles(readFileSync(rolesFile, "utf8"), `${name}/roles.json`);
    const dir = path.dirname(example);
    const bound = bindTemplatePage(
      marked,
      roles,
      name,
      new Map([...readLinkedSheets(marked, dir), ...readLinkedScripts(marked, dir)])
    );
    writeFileSync(example, canvas(withResolver(bound.html), [...bound.sheets.values()]));
    for (const [href, css] of bound.sheets) writeFileSync(path.join(dest, folder, href), css);
  }
}

/** The `checkStagedTemplates` entries of every staged template (`outputSkills`: output type → skill). */
export function stagedTemplateEntries(dest, templates, outputSkills) {
  return templates.map((template) => {
    const skill = outputSkills[template.outputType];
    const folder = path.join("skills", skill, "templates", template.id);
    const example = path.join(dest, folder, "example.html");
    const html = existsSync(example) ? readFileSync(example, "utf8") : null;
    return {
      key: `${skill}/${template.id}`,
      outputType: template.outputType,
      html,
      sheets: html === null ? [] : [...readLinkedSheets(html, path.dirname(example)).values()],
      scripts: html === null ? new Map() : readLinkedScripts(html, path.dirname(example))
    };
  });
}

/**
 * Check the staged examples against the contract. `entries`: `{ key, outputType, html, sheets }`
 * (`html` null = no example; `sheets`: the CSS texts of its local stylesheets; `scripts`: its
 * local scripts, src → JavaScript). Any finding throws:
 * a template that cannot take a design system never ships.
 */
export function checkStagedTemplates(entries, log = console.error) {
  let checked = 0;
  const failures = [];
  for (const { key, outputType, html, sheets = [], scripts = new Map() } of entries) {
    if (html === null || NO_STYLESHEET_OUTPUT_TYPES.has(outputType)) continue;
    checked++;
    const findings = templateRoleFindings(html, sheets, scripts);
    if (findings.length > 0) failures.push(`${key}:\n  ${findings.join("\n  ")}`);
  }
  if (failures.length > 0) {
    throw new Error(`design pack: template token contract broken:\n${failures.join("\n")}`);
  }
  log(`[design-pack] template token contract: ${checked} examples conform`);
  return { checked };
}

/* ---------- command line ---------- */

function stagedTemplates(stageDir, only) {
  const pack = path.join(stageDir, "design-pack");
  const index = existsSync(path.join(pack, "index.json"))
    ? JSON.parse(readFileSync(path.join(pack, "index.json"), "utf8"))
    : { templates: [] };
  const skipped = new Set(
    index.templates
      .filter((t) => NO_STYLESHEET_OUTPUT_TYPES.has(t.outputType))
      .map((t) => `${t.skill}/${t.id}`)
  );
  const out = [];
  for (const skill of existsSync(path.join(pack, "skills"))
    ? readdirSync(path.join(pack, "skills"))
    : []) {
    const dir = path.join(pack, "skills", skill, "templates");
    for (const id of existsSync(dir) ? readdirSync(dir).sort() : []) {
      const file = path.join(dir, id, "example.html");
      const key = `${skill}/${id}`;
      if (existsSync(file) && !skipped.has(key) && (!only || only === key)) out.push({ key, file });
    }
  }
  return out;
}

async function main(argv) {
  const [command, stageDir, which] = argv;
  if (!["propose", "check"].includes(command) || !stageDir || (command === "propose" && !which)) {
    console.error(
      "usage: design-pack-template-roles.mjs propose <stageDir> <skill>/<id>\n       design-pack-template-roles.mjs check <stageDir> [<skill>/<id>]"
    );
    return 1;
  }
  const templates = stagedTemplates(path.resolve(stageDir), which);
  if (templates.length === 0) {
    console.error(`no staged template ${which ?? ""} under ${stageDir}`);
    return 1;
  }
  if (command === "propose") {
    const { proposeRoles } = await import("./design-pack-template-propose.mjs");
    const html = readFileSync(templates[0].file, "utf8");
    const sheets = [...readLinkedSheets(html, path.dirname(templates[0].file)).values()];
    console.log(proposeRoles(html, sheets));
    return 0;
  }
  const { templateRoleFindings } = await import("./design-pack-template-findings.mjs");
  let withFindings = 0;
  for (const { key, file } of templates) {
    const html = readFileSync(file, "utf8");
    const findings = templateRoleFindings(
      html,
      [...readLinkedSheets(html, path.dirname(file)).values()],
      readLinkedScripts(html, path.dirname(file))
    );
    if (findings.length > 0) withFindings++;
    console.log(`${key}: ${findings.length === 0 ? "ok" : `${findings.length} finding(s)`}`);
    for (const finding of findings) console.log(`  ${finding}`);
  }
  console.log(`${withFindings} of ${templates.length} template(s) with findings`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
