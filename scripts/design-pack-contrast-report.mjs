/**
 * The pure half of the template × design-system contrast audit
 * (`design-pack-contrast-audit.mjs` renders; this module injects, diffs, classifies
 * and writes the summary). Findings are the rows of the runtime's own contrast check
 * (`LOW_CONTRAST_DETAIL_SCRIPT`); nothing here judges contrast itself except naming
 * which pack roles a failing foreground / background pair belongs to.
 */

import { COLOR_ROLES as SCHEMA_COLOR_ROLES } from "./design-pack-template-schema.mjs";

/** The roles every pack system defines (the template schema's, but the runtime-only `focus`). */
export const COLOR_ROLES = SCHEMA_COLOR_ROLES.filter((role) => role !== "focus");

const SURFACES = new Set(["bg", "surface", "surface-warm"]);
const TEXTS = new Set(["fg", "fg-2", "muted", "meta", "accent", "success", "warn", "danger"]);
const STATUS = new Set(["success", "warn", "danger"]);
const ACCENTS = new Set(["accent", "accent-hover", "accent-active"]);
/** The role a color is named after when several share it: the ones a template paints with before the rule colors. */
const NAMING = [
  ...COLOR_ROLES.filter((r) => !/^(meta|border)/.test(r)),
  "meta",
  "border",
  "border-soft"
];
/** Colors this close are the same one (the probe and the check round a color through the canvas separately). */
const SAME_COLOR_DISTANCE = 3;
/** A derived color (a color-mix of two roles) sits this close to the role it was mixed toward. */
const NEAR_ROLE_DISTANCE = 48;

/** The contract's pure white / pure black expression (`oklch(from var(--fg) 1 0 h)`), whatever it is mixed into. */
const PURE_LITERAL = /oklch\(\s*from\s+var\(--fg\)\s+[01]\s+0\s+h\s*\)/;

/** Rewrite a page the way a design page does: the system's stylesheet right after the real `<head>`, the theme on `<html>`. */
export function linkSystem(html, href, theme) {
  const blanked = html.replace(/<!--[\s\S]*?-->/g, (m) => " ".repeat(m.length));
  const link = `<link rel="stylesheet" href="${href}">`;
  const head = /<head\b[^>]*>/i.exec(blanked);
  const htmlTag = /<html\b[^>]*>/i.exec(blanked);
  let at = 0;
  if (head) at = head.index + head[0].length;
  else if (htmlTag) at = htmlTag.index + htmlTag[0].length;
  let out = `${html.slice(0, at)}\n${link}\n${html.slice(at)}`;
  if (theme) out = setTheme(out, htmlTag, theme);
  return out;
}

function setTheme(html, htmlTag, theme) {
  if (!htmlTag) return `<html data-theme="${theme}">${html}`;
  const tag = html.slice(htmlTag.index, htmlTag.index + htmlTag[0].length);
  const next = /\sdata-theme\s*=/i.test(tag)
    ? tag.replace(/(\sdata-theme\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/i, `$1"${theme}"`)
    : tag.replace(/<html\b/i, `<html data-theme="${theme}"`);
  return html.slice(0, htmlTag.index) + next + html.slice(htmlTag.index + tag.length);
}

/** Slide numbers to look at: all of a short deck, an even spread (first and last included) of a long one. */
export function sampleSlides(total, max) {
  if (!(total > 1)) return [0];
  const count = Math.min(total, max);
  if (count === total) return Array.from({ length: total }, (_, i) => i + 1);
  return [
    ...new Set(
      Array.from({ length: count }, (_, i) => 1 + Math.round((i * (total - 1)) / (count - 1)))
    )
  ];
}

const key = (slide, finding) => `${slide}|${finding.path}`;

/** Findings with a system that the plain render of the same slide does not have. */
export function regressions(plainSlides, variantSlides) {
  const plain = new Set(
    plainSlides.flatMap(({ slide, findings }) => findings.map((f) => key(slide, f)))
  );
  return variantSlides.flatMap(({ slide, findings }) =>
    findings.filter((f) => !plain.has(key(slide, f))).map((f) => ({ ...f, slide }))
  );
}

export function hexToRgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The role a color is: an exact match, else the nearest role within `NEAR_ROLE_DISTANCE` (a derived color), else null. */
export function roleOf(hex, roles, candidates = COLOR_ROLES) {
  const rgb = hexToRgb(hex);
  const close = [];
  for (const role of candidates) {
    if (!roles[role]) continue;
    const other = hexToRgb(roles[role]);
    close.push({ role, distance: rgb.reduce((sum, v, i) => sum + Math.abs(v - other[i]), 0) });
  }
  close.sort((a, b) => a.distance - b.distance || NAMING.indexOf(a.role) - NAMING.indexOf(b.role));
  const best = close[0];
  if (!best || best.distance > NEAR_ROLE_DISTANCE) return null;
  const exact = best.distance <= SAME_COLOR_DISTANCE;
  // Roles sharing one color (accent-on and bg often do) are all that color.
  const all = exact
    ? close.filter((c) => c.distance <= SAME_COLOR_DISTANCE).map((c) => c.role)
    : [best.role];
  return { role: best.role, exact, all };
}

function label(hex, roles) {
  const found = roleOf(hex, roles);
  if (found)
    return {
      name: found.exact ? found.role : `~${found.role}`,
      role: found.role,
      all: found.all,
      exact: found.exact
    };
  if (hex === "#ffffff") return { name: "white", role: null, all: [], exact: true };
  if (hex === "#000000") return { name: "black", role: null, all: [], exact: true };
  return { name: "other", role: null, all: [], exact: false };
}

export function isDesignedPair(fg, bg) {
  if (TEXTS.has(fg) && SURFACES.has(bg)) return true;
  if (fg === "accent-on" && ACCENTS.has(bg)) return true;
  if (STATUS.has(bg) && fg === `${bg}-on`) return true;
  return SURFACES.has(fg) && bg === "fg";
}

/** Every pairing a system's roles are meant to satisfy. */
export const designedPairs = () => {
  const roles = COLOR_ROLES.filter((r) => r !== "border" && r !== "border-soft");
  return roles.flatMap((fg) => roles.filter((bg) => isDesignedPair(fg, bg)).map((bg) => [fg, bg]));
};

/**
 * Which pack roles the failing pair is made of and what kind of case it is: `system` (the
 * system's own roles for that pairing fail, not a template bug) or a template class naming
 * the mapping behind it. `decl` is the winning color / background declaration, when known.
 */
export function classify(finding, roles, decl = {}, failsPair = () => false) {
  const fg = label(finding.fg, roles);
  const bg = finding.canvas
    ? { name: "canvas", role: null, all: [], exact: true }
    : label(finding.bg, roles);
  const designed = fg.all.some((f) => bg.all.some((b) => isDesignedPair(f, b)));
  const failing = fg.all.some((f) => bg.all.some((b) => failsPair(f, b)));
  const base = { fgLabel: fg.name, bgLabel: bg.name, pair: `${fg.name} on ${bg.name}` };
  const own = (cls) => ({ ...base, kind: "template", cls });
  if (fg.exact && bg.exact && designed) return { ...base, kind: "system", cls: "system role pair" };
  if (fg.exact && bg.role && !bg.exact && designed && failing)
    return { ...base, kind: "system", cls: "system role pair on a tinted ground" };
  if (finding.canvas) return own("no page background (white canvas)");
  if (PURE_LITERAL.test(decl.bgDecl ?? "")) return own("text on a pure white/black ground");
  if (bg.all.some((r) => ACCENTS.has(r)) && !fg.all.includes("accent-on"))
    return own("ink on accent");
  if (bg.exact && bg.all.some((r) => STATUS.has(r))) return own("ink on a status-color ground");
  if (fg.all.includes("accent-on") && !bg.all.some((r) => ACCENTS.has(r)))
    return own("accent-on off the accent");
  if (PURE_LITERAL.test(decl.fgDecl ?? "")) return own("pure white/black text");
  if (decl.faded && bg.exact) return own("faded text (opacity or alpha) on a role ground");
  if (!bg.exact) return own("derived ground");
  if (!fg.exact) return own("derived text color");
  if (fg.role === bg.role) return own("same role as text and ground");
  return own("role pair the system does not pair");
}

const declFields = ({ fgDecl, fgSelector, bgDecl, bgSelector, bgOwner, faded } = {}) => ({
  faded,
  fgDecl,
  fgSelector,
  bgDecl,
  bgSelector,
  bgOwner
});

/** The element paths a template's system renders newly fail (what the attribution has to look up). */
export const regressionPaths = ({ plain, variants }) => [
  ...new Set(variants.flatMap((v) => regressions(plain, v.slides).map((r) => r.path)))
];

/**
 * One entry per template: the regressions of every system render, classified. `ctx` reads the
 * run: `rolesOf(system, theme)`, `declsOf(path)`, `isWeakVariant(system, theme)` and
 * `intrinsicOf(system, theme)` (the set of "fg on bg" pairs the system itself fails).
 */
export function summarizeTemplate(
  { skill, id, outputType, plain, variants, error },
  { rolesOf, declsOf = () => ({}), isWeakVariant = () => false, intrinsicOf = () => new Set() }
) {
  const rows = [];
  for (const variant of variants) {
    const roles = rolesOf(variant.system, variant.theme);
    const weak = isWeakVariant(variant.system, variant.theme);
    const failing = intrinsicOf(variant.system, variant.theme);
    for (const hit of regressions(plain, variant.slides)) {
      rows.push({
        system: variant.system,
        theme: variant.theme,
        slide: hit.slide,
        path: hit.path,
        text: hit.text,
        fg: hit.fg,
        bg: hit.bg,
        canvas: hit.canvas,
        ratio: hit.ratio,
        needs: hit.needs,
        ...declFields(declsOf(hit.path)),
        ...classify(hit, roles, declsOf(hit.path), (fg, bg) => failing.has(`${fg} on ${bg}`)),
        ...(weak ? { kind: "system", cls: "variant whose own text/ground pairing fails" } : {})
      });
    }
  }
  const own = rows.filter((row) => row.kind === "template");
  return {
    skill,
    id,
    outputType,
    slidesChecked: plain.length,
    plainFindings: plain.reduce((n, s) => n + s.findings.length, 0),
    regressions: own.length,
    distinctElements: new Set(own.map((row) => `${row.slide}|${row.path}`)).size,
    systemsAffected: [...new Set(own.map((row) => `${row.system}/${row.theme}`))].length,
    systemSide: rows.length - own.length,
    ...(error ? { error } : {}),
    rows
  };
}

export const rankTemplates = (templates) =>
  [...templates].sort(
    (a, b) =>
      b.regressions - a.regressions ||
      b.distinctElements - a.distinctElements ||
      a.id.localeCompare(b.id)
  );

const tally = (items, by) => {
  const counts = new Map();
  for (const item of items) counts.set(by(item), (counts.get(by(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
};

const cell = (value) => String(value).replaceAll("|", "\\|");

export function renderSummary(report, { top = 25, examples = 3 } = {}) {
  const ranked = rankTemplates(report.templates);
  const all = ranked.flatMap((t) => t.rows);
  const own = all.filter((row) => row.kind === "template");
  const side = all.filter((row) => row.kind === "system");
  const out = [
    "# Contrast audit: template x design system",
    "",
    `${report.templates.length} templates, systems ${report.systems.join(", ")}; dark variant rendered for ${report.darkSystems.join(", ")}.`,
    `${own.length} template-side regressions in ${ranked.filter((t) => t.regressions > 0).length} templates, ${side.length} system-side (the system's own roles for the pairing fail).`,
    "",
    `Variants whose own body text fails AA on its main grounds (their rows count as system-side): ${(report.weakVariants ?? []).join(", ") || "none"}.`,
    "",
    "## Classes (template side)",
    "",
    "| class | regressions | templates |",
    "|---|---|---|"
  ];
  for (const [cls, count] of tally(own, (row) => row.cls)) {
    const templates = new Set(
      ranked
        .filter((t) => t.rows.some((row) => row.kind === "template" && row.cls === cls))
        .map((t) => t.id)
    );
    out.push(`| ${cell(cls)} | ${count} | ${templates.size} |`);
  }
  out.push("", "## Role pairs (template side)", "", "| fg on bg | regressions |", "|---|---|");
  for (const [pair, count] of tally(own, (row) => row.pair).slice(0, 20))
    out.push(`| ${cell(pair)} | ${count} |`);
  out.push(
    "",
    "## Declarations behind the failures (template side)",
    "",
    "| text color | ground | elements | templates |",
    "|---|---|---|---|"
  );
  for (const [pair, [elements, templates]] of declTable(ranked).slice(0, 30))
    out.push(`| ${pair} | ${elements} | ${templates} |`);
  out.push(
    "",
    "## Pairings the systems fail themselves",
    "",
    "| system / theme | pairs below AA: count, worst six (ratio) |",
    "|---|---|"
  );
  for (const [system, themes] of Object.entries(report.intrinsic ?? {}))
    for (const [theme, failing] of Object.entries(themes))
      if (failing.length)
        out.push(
          `| ${system}/${theme} | ${failing.length}: ${cell(
            failing
              .slice(0, 6)
              .map((f) => `${f.pair} ${f.ratio}`)
              .join("; ")
          )} |`
        );
  out.push(
    "",
    "## System-side hits in templates",
    "",
    "| system / theme | fg on bg | regressions |",
    "|---|---|---|"
  );
  for (const [pair, count] of tally(
    side,
    (row) => `${row.system}/${row.theme} | ${row.pair}`
  ).slice(0, 25))
    out.push(`| ${cell(pair)} | ${count} |`);
  out.push(
    "",
    `## Templates ranked (top ${top})`,
    "",
    "| template | regressions | elements | systems | classes |",
    "|---|---|---|---|---|"
  );
  for (const t of ranked.slice(0, top)) {
    const classes = tally(
      t.rows.filter((row) => row.kind === "template"),
      (row) => row.cls
    )
      .map(([cls, count]) => `${cls} (${count})`)
      .join("; ");
    out.push(
      `| ${t.skill}/${t.id} | ${t.regressions} | ${t.distinctElements} | ${t.systemsAffected} | ${cell(classes)} |`
    );
  }
  out.push("", "## Examples", "");
  for (const t of ranked.slice(0, top).filter((t) => t.regressions > 0)) {
    out.push(`### ${t.skill}/${t.id}`, "");
    const seen = new Set();
    for (const row of t.rows.filter((r) => r.kind === "template")) {
      if (seen.has(row.cls + row.path)) continue;
      seen.add(row.cls + row.path);
      if (seen.size > examples * 2) break;
      out.push(
        `- ${row.cls}: \`${row.path.split(" > ").slice(-3).join(" > ")}\` "${row.text}" ${row.fg} on ${row.bg} = ${row.ratio}:1 (needs ${row.needs}) in ${row.system}/${row.theme}${row.slide ? `, slide ${row.slide}` : ""} [${row.pair}]`
      );
    }
    out.push("");
  }
  const failed = report.templates.filter((t) => t.error);
  if (failed.length)
    out.push("## Not rendered", "", ...failed.map((t) => `- ${t.skill}/${t.id}: ${t.error}`), "");
  return out.join("\n");
}

/** The winning text-color / ground declaration pairs of the template-side failures, by distinct element. */
function declTable(templates) {
  const groups = new Map();
  for (const t of templates)
    for (const row of t.rows) {
      if (row.kind !== "template") continue;
      const key = `${cell(`\`${row.fgDecl ?? "inherited"}\``)} | ${cell(`\`${row.bgDecl ?? "canvas"}\``)}`;
      const group = groups.get(key) ?? { elements: new Set(), templates: new Set() };
      group.elements.add(`${t.id}|${row.slide}|${row.path}`);
      group.templates.add(t.id);
      groups.set(key, group);
    }
  return [...groups]
    .map(([key, g]) => [key, [g.elements.size, g.templates.size]])
    .sort((a, b) => b[1][0] - a[1][0]);
}

/** A variant is weak when the system's own body text on its main grounds is under AA. */
export const weakVariants = (intrinsic) =>
  new Set(
    Object.entries(intrinsic).flatMap(([system, themes]) =>
      Object.entries(themes)
        .filter(([, failing]) =>
          failing.some((f) => f.pair === "fg on bg" || f.pair === "fg on surface")
        )
        .map(([theme]) => `${system}/${theme}`)
    )
  );
