/**
 * The `fonts/README.md` staged beside the pinned fonts of a skill: one `read_skill_file` call tells
 * a model which families ship, in which weights and files, how to copy one into the artifact and
 * how to declare it. Generated from the fonts' own `index.json` (family / style / weight / file),
 * so it cannot drift from the files that are staged.
 */

const FAMILY_ORDER = (a, b) => a.family.localeCompare(b.family, "en");

function isEntry(entry) {
  return ["file", "family", "style", "weight"].every(
    (key) => typeof entry?.[key] === "string" && entry[key] !== ""
  );
}

/** `[{ file, family, style, weight, note? }]` from the pinned `index.json`; anything else fails staging. */
export function parseFontIndex(text) {
  const entries = JSON.parse(text);
  if (!Array.isArray(entries) || entries.length === 0 || !entries.every(isEntry)) {
    throw new Error(
      "design pack: fonts/index.json is not a list of { file, family, style, weight }"
    );
  }
  return entries;
}

function weightLabel(entry) {
  return entry.style === "italic" ? `${entry.weight} italic` : entry.weight;
}

function firstNumber(label) {
  return Number.parseInt(label, 10);
}

/** One table row per family: its weights / styles and the files that carry them. */
function familyRows(entries) {
  const families = new Map();
  for (const entry of [...entries].sort(FAMILY_ORDER)) {
    const list = families.get(entry.family) ?? [];
    list.push(entry);
    families.set(entry.family, list);
  }
  return [...families].map(([family, list]) => {
    const sorted = [...list].sort(
      (a, b) =>
        firstNumber(a.weight) - firstNumber(b.weight) ||
        (a.style === "italic") - (b.style === "italic")
    );
    const subset = sorted.some((entry) => entry.note) ? " (CJK subset)" : "";
    const weights = sorted.map(weightLabel).join(", ");
    const files = sorted.map((entry) => `\`${entry.file}\``).join(", ");
    return `| ${family}${subset} | ${weights} | ${files} |`;
  });
}

/** The README's text for the fonts listed in `entries`. */
export function buildFontsReadme(entries) {
  const example = [...entries].sort(FAMILY_ORDER)[0];
  const sample = entries.find((entry) => entry.family === "Inter") ?? example;
  return [
    "# Fonts shipped with this skill",
    "",
    "Open-licence web fonts (SIL OFL 1.1; `LICENSES.md` and `OFL.txt` sit beside this file). Use one",
    "only when the brief or the user's attachments name no font of their own; the files are never",
    "renamed or subset.",
    "",
    "| Family | Weights | Files |",
    "|---|---|---|",
    ...familyRows(entries),
    "",
    "## Use one",
    "",
    "Copy each file the page uses, byte for byte, into the artifact folder:",
    "",
    `\`read_skill_file path=fonts/${sample.file} to=artifacts/<name>/assets/fonts/${sample.file}\``,
    "",
    "Then declare it in the page, one rule per file, and set the `font-family` of the film or page:",
    "",
    "```css",
    "@font-face {",
    `  font-family: "${sample.family}";`,
    `  src: url("assets/fonts/${sample.file}") format("woff");`,
    `  font-weight: ${sample.weight};`,
    `  font-style: ${sample.style};`,
    "  font-display: block;",
    "}",
    "```",
    "",
    "A family that is not listed here: a `<link>` to Google Fonts (`fonts.googleapis.com`, which",
    "loads files from `fonts.gstatic.com`) works in the preview and in the exports; then a system",
    "stack as the fallback in `font-family`.",
    ""
  ].join("\n");
}
