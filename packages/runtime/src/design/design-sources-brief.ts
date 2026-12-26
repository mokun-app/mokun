/** The model-facing words (English) of a design-system setup: one line per source and the first message. */

import path from "node:path";

/** What a components draft holds, for its line of the brief. */
export interface ComponentsDraft {
  dir: string;
  count: number;
  rendered: number;
  native: number;
  frameworks: string;
  tailwind?: string;
}

/** The brief's line for a components draft: what is in it and how the result keeps it. */
export function componentsSource(source: string, draft: ComponentsDraft): string {
  const native =
    draft.native > 0
      ? ` ${draft.native} of the components are SwiftUI views (\`platform: "swiftui"\` in \`components.json\`): their snippet is a maintained web recreation of the Swift source on the token custom properties of \`tokens.json\` / \`tokens.css\`, not the real view; where \`components/<id>.png\` exists it is a picture of the REAL view, so judge the recreation against it, and where none exists say that no picture was taken.`
      : "";
  const tailwind = draft.tailwind
    ? ` \`bundle.css\` ends with the Tailwind CSS Mokun compiled from \`${draft.tailwind}\` (a theme kept in a JavaScript config or plugin is not in it).`
    : "";
  const kinds = `${draft.rendered} rendered from the source, ${draft.count - draft.rendered} described`;
  return `- ${draft.native === draft.count ? "SwiftUI views" : `${draft.frameworks} components`} found in ${source}, read into \`${draft.dir}\`: \`components.json\` lists ${draft.count} components (id, title, source file, props) with \`components/<id>.html\`, a snippet (${kinds}) and, where one was rendered, \`components/<id>.png\`; \`README.md\` says how they were found and what each kind means. \`components/bundle.js\` + \`bundle.css\`, when present, is the browser bundle those snippets came from (\`window.<Namespace>.mount(element, name, props)\`), typed by \`components/bundle.d.ts\`.${tailwind} \`components/<id>.md\` is each component's README (props, variants, the sample props of its picture, the files it was built from). \`tokens.json\` lists the stylesheet tokens with where each is used and contrast flags. Look at the pictures and judge each against its source, then curate them into a building kit (Build, step 6): keep the snippets, pictures, bundle and \`components.json\` unchanged in the result and never rewrite a component as a look-alike.${native}`;
}

/** The brief's line for a fetched GitHub repository. */
export function githubSourceLine(source: {
  url: string;
  path: string;
  ref?: string;
  commit?: string;
}): string {
  const at = [
    source.ref && `branch ${source.ref}`,
    source.commit && `commit ${source.commit.slice(0, 12)}`
  ]
    .filter(Boolean)
    .join(", ");
  return `- GitHub repository ${source.url}${at ? ` (${at})` : ""}, fetched to \`${source.path}\`: code. Extract the design tokens it defines (CSS custom properties, theme or Tailwind config, token JSON), the fonts it loads, the components it ships with their variants and states, and its logo and icon files.`;
}

/** The brief's line for a captured website. */
export function websiteSourceLine(source: {
  url: string;
  path: string;
  fetchedAt: number;
}): string {
  return `- Website ${source.url}, captured once (${new Date(source.fetchedAt).toISOString().slice(0, 10)}) into \`${source.path}\`: \`SOURCE.md\` says what was captured and what was not. \`extracted.json\` holds values measured from the rendered page — per element role (headings, paragraph, link, button, input, card), the palette by rendered area, type families and sizes, radii, spacing, shadows and the \`:root\` custom properties — plus \`logoCandidates\`; \`styles/\` has its own stylesheets and \`assets/\` the logo candidates. The desktop and phone screenshots are attached to the first message. Treat the measurements as evidence and judge roles (which color is the accent, which family is the display face) against the screenshots; say what you inferred. Do not copy the site's logos or imagery beyond what the user owns.`;
}

/** The brief's line for a local folder (an absolute path). */
export function folderSourceLine(folder: string): string {
  return `- Local folder \`${folder}\`: the user's files. Extract the same: tokens, fonts, components, logos and brand imagery, and any written brand or usage guidelines.`;
}

/** The brief's line for a Figma file read into a draft. */
export function figSourceLine(file: string, draft: { title: string; dir: string }): string {
  return `- Figma file "${draft.title}" (\`${path.basename(file)}\`), read locally into \`${draft.dir}\`: \`tokens.css\` / \`tokens.json\` hold its color, text and effect styles and its variables (with their modes); roles such as \`--bg\` / \`--accent\` that the file does not name were derived from how its layers use the colors (README.md says which). README.md lists its pages and components; \`assets/\` holds its images (component images under \`assets/logos/\`). Treat the declared styles and variables as the source of truth and check the derived roles against the thumbnail. A .fig holds no font files.`;
}

/** The brief's line for a PowerPoint template read into a draft. */
export function officeSourceLine(file: string, draft: { title: string; dir: string }): string {
  return `- PowerPoint template "${draft.title}" (\`${path.basename(file)}\`), read locally into \`${draft.dir}\`: the design system of the user's company deck. \`template/${path.basename(file)}\` is the template (a sample deck's without its slides) — the PowerPoint export builds on its masters, layouts, theme and logos, so never rewrite it. \`office-template.json\` lists every slide layout with its placeholders and their positions in percent of the slide; \`layouts/\` holds one picture per layout (the first ones are attached to the first message); \`tokens.css\` / \`tokens.json\` carry the theme's colors and fonts and \`assets/\` the pictures its masters and layouts use (logos). README.md says what could not carry over. When the file is a sample deck, \`components/\` and \`components.json\` hold each shown slide as an HTML snippet with a picture: curate them into a building kit (named components, when to use each, the styles they share as classes in \`components.css\` that work in a slide and in a flowing page) and keep the snippets, pictures and \`components.json\` unchanged in the result. Take the colors, type and logo from the theme and the layouts, and copy \`template/\`, \`office-template.json\` and \`layouts/\` unchanged into the result's design-system folder: decks made with this system declare those layouts, and the PowerPoint export builds on that template.`;
}

/** The brief's line for the attached asset files. */
export function assetsSourceLine(assets: readonly string[]): string {
  return `- Attached files (${assets.map((file) => path.basename(file)).join(", ")}): fonts, logos and images the user chose — use the font files for the system's @font-face rules and keep the logos as the system's logo assets.`;
}

/** The first message of the design-system project. */
export function setupBrief(
  name: string,
  input: { blurb?: string; notes?: string },
  sources: readonly string[]
): string {
  return [
    `Set up the design system for ${name}.`,
    ...(input.blurb?.trim() ? ["", input.blurb.trim()] : []),
    "",
    sources.length > 0
      ? "Sources (read-only: read them, never edit them):"
      : "No sources were given: build the system from the description above.",
    ...sources,
    ...(input.notes?.trim() ? ["", "Notes from the user:", input.notes.trim()] : []),
    "",
    "Write the result in the design-system layout the design_system skill describes."
  ].join("\n");
}
