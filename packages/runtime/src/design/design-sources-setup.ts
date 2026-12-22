import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { ATTACHMENT_LIMITS } from "../attachments/attachment-limits.js";
import type { GitRunner } from "../skills/registry/github-repo-fetch.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { refuse, type DesignDepsResult } from "./design-error.js";
import type { DesignWarning } from "./design-warning.js";
import { readFigImport, withTokensStylesheet } from "./design-system-import.js";
import { codeAndNativeComponentFiles } from "./design-system-code-and-native.js";
import { frameworksOf } from "./code-components/framework.js";
import { readOfficeImport } from "./design-system-office.js";
import type { RenderDeckPages } from "./design-system-office-render.js";
import { OFFICE_TEMPLATE_FILE } from "./project-office-template.js";
import { designSourcesDir, fetchDesignSource, fetchWebsiteSource } from "./design-sources.js";
import type { WebsiteGuard } from "./design-website-fetch.js";
import { trimEnds } from "../utils/char-trim.js";

/**
 * "Set up your design system" (the Design tab's guided form): turn what the
 * user named — company name and blurb, GitHub URLs, website addresses, local
 * folders, Figma files, font / logo / image files, notes — into the material a
 * `design_system` project starts from. The client creates that project with
 * the existing APIs (create, `addChatProjectBriefFile` for `files`,
 * `attachChatProjectReadOnlyPath` for `readOnlyPaths`) and sends `brief`.
 *
 * - GitHub URLs are fetched shallow (`design-sources.ts`) → read-only paths;
 * - each website address is captured once (`design-website-capture.ts`) into
 *   a draft folder → a read-only path, and its two screenshots → brief files;
 * - folders pass through as read-only paths;
 * - each `.fig` is read locally into a draft design-system folder
 *   (`<configDir>/design-sources/figma/<slug>/`, the shared layout:
 *   `tokens.css`, `tokens.json`, `README.md`, `assets/`) → a read-only path,
 *   and its token sheet, notes and thumbnail → brief files;
 * - each PowerPoint template (`.potx` / `.pptx`) is read the same way into
 *   `<configDir>/design-sources/powerpoint/<slug>/` (the original template
 *   stays in it, `design-system-office.ts`) → a read-only path, and its notes,
 *   layout catalog and a few layout pictures → brief files;
 * - a GitHub repository or a folder that is a React, Svelte or Vue component library also
 *   gets a components draft (`<configDir>/design-sources/components/<slug>/`:
 *   `components.json`, a snippet and a picture per component, a browser
 *   bundle, `tokens.json` with usage notes, `design-system-code-components.ts`)
 *   → one more read-only path, never a change to the source;
 * - asset files pass through as brief files.
 *
 * The brief is model-facing (English); the user's own words stay verbatim.
 */

export interface DesignSystemSetupInput {
  name: string;
  blurb?: string;
  notes?: string;
  githubUrls?: string[];
  /** Website addresses (https) captured as sources. */
  urls?: string[];
  folders?: string[];
  figFiles?: string[];
  /** PowerPoint templates (`.potx` / `.pptx`). */
  officeFiles?: string[];
  assetFiles?: string[];
}

export interface DesignSystemSetupResult extends DesignDepsResult {
  brief: string;
  readOnlyPaths: string[];
  files: string[];
  warnings: string[];
}

/**
 * Layout pictures of a PowerPoint template that go to the first message beside
 * its notes and catalog: the layouts a deck starts from come first, the
 * catalog names the rest. Each is a small PNG; a message carries few files.
 * @provenance design
 */
const OFFICE_BRIEF_LAYOUT_PICTURES = 3;

const isDirectory = (file: string) =>
  statSync(file, { throwIfNoEntry: false })?.isDirectory() === true;
const isFile = (file: string) => statSync(file, { throwIfNoEntry: false })?.isFile() === true;

const clean = (list: readonly string[] | undefined): string[] => [
  ...new Set((list ?? []).map((entry) => entry.trim()).filter(Boolean))
];

function draftSlug(file: string, fallback: string): string {
  const stem = trimEnds(
    path
      .basename(file, path.extname(file))
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-"),
    "-"
  ).slice(0, 40);
  const hash = createHash("sha1").update(path.resolve(file)).digest("hex").slice(0, 8);
  return `${stem || fallback}-${hash}`;
}

interface Draft {
  title: string;
  dir: string;
  brief: string[];
  warnings: string[];
}

/**
 * Write a read file's design-system files into its draft folder
 * (`<design-sources>/<kind>/<slug>/`, replacing an earlier draft) and copy the
 * `briefFiles` (rel path in the folder → name suffix) under names of their own:
 * several drafts each carry a README.md.
 */
function writeDraft(
  kind: string,
  file: string,
  configDir: string,
  imported: {
    title: string;
    files: ReadonlyMap<string, Uint8Array>;
    warnings: readonly DesignWarning[];
  },
  briefFiles: ReadonlyArray<readonly [rel: string, suffix: string]>
): Draft {
  const slug = draftSlug(file, kind);
  const root = path.join(designSourcesDir(configDir), kind);
  const dir = path.join(root, slug);
  const staging = path.join(root, `.${slug}-${process.pid}-${randomBytes(4).toString("hex")}`);
  try {
    for (const [rel, bytes] of imported.files) {
      const target = path.join(staging, ...rel.split("/"));
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, bytes);
    }
    rmSync(dir, { recursive: true, force: true });
    renameSync(staging, dir);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  const briefDir = path.join(root, `${slug}.brief`);
  rmSync(briefDir, { recursive: true, force: true });
  mkdirSync(briefDir, { recursive: true });
  const brief: string[] = [];
  for (const [rel, suffix] of briefFiles) {
    const bytes = imported.files.get(rel);
    if (!bytes) continue;
    const copy = path.join(briefDir, `${slug}-${suffix}`);
    writeFileSync(copy, bytes);
    brief.push(copy);
  }
  return {
    title: imported.title,
    dir,
    brief,
    warnings: imported.warnings.map((warning) => warning.text)
  };
}

/** A `.fig`'s token sheet, notes and thumbnail. */
async function writeFigDraft(file: string, configDir: string): Promise<Draft> {
  return writeDraft("figma", file, configDir, await readFigImport(file), [
    ["tokens.css", "tokens.css"],
    ["README.md", "figma.md"],
    ["preview/thumbnail.png", "thumbnail.png"]
  ]);
}

/** A PowerPoint template's notes, layout catalog and its first layout pictures. */
async function writeOfficeDraft(
  file: string,
  configDir: string,
  render: RenderDeckPages | undefined
): Promise<Draft> {
  const imported = await readOfficeImport(file, render ? { render } : {});
  const office = { ...imported, files: withTokensStylesheet(imported.files) };
  const pictures = [...office.files.keys()]
    .filter((rel) => rel.startsWith("layouts/"))
    .sort()
    .slice(0, OFFICE_BRIEF_LAYOUT_PICTURES);
  return writeDraft("powerpoint", file, configDir, office, [
    ["README.md", "powerpoint.md"],
    ["tokens.css", "tokens.css"],
    [OFFICE_TEMPLATE_FILE, "office-template.json"],
    ...pictures.map((rel) => [rel, `layout-${rel.slice("layouts/".length)}`] as const)
  ]);
}

/** The brief's line for a components draft: what is in it and how the result keeps it. */
function componentsSource(
  source: string,
  draft: {
    dir: string;
    count: number;
    rendered: number;
    native: number;
    frameworks: string;
    tailwind?: string;
  }
): string {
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

/**
 * The components draft of a code source: the React, Svelte and Vue components found in it as
 * a design system's components, or null when the source has none (or reading
 * it failed — the model still reads the source itself).
 */
async function writeComponentsDraft(
  dir: string,
  configDir: string,
  warnings: string[]
): Promise<{
  dir: string;
  count: number;
  rendered: number;
  native: number;
  frameworks: string;
  tailwind?: string;
} | null> {
  try {
    const components = await codeAndNativeComponentFiles({ root: dir });
    if (!components) return null;
    const files = new Map(components.files);
    files.set("README.md", new TextEncoder().encode(components.readme));
    const draft = writeDraft(
      "components",
      dir,
      configDir,
      { title: path.basename(dir), files, warnings: components.warnings },
      []
    );
    warnings.push(...draft.warnings.map((warning) => `${path.basename(dir)}: ${warning}`));
    return {
      dir: draft.dir,
      count: components.index.length,
      rendered: components.rendered,
      native: components.index.filter((entry) => entry.platform !== undefined).length,
      frameworks: frameworksOf(components.index),
      ...(components.tailwind && !components.tailwind.error
        ? { tailwind: components.tailwind.sheet }
        : {})
    };
  } catch (error) {
    warnings.push(`${path.basename(dir)}: ${unknownErrorMessage(error)}`);
    return null;
  }
}

/** The two screenshots of a website draft as brief files, under names of their own. */
function websiteBriefFiles(draftDir: string, slug: string): string[] {
  const briefDir = path.join(path.dirname(draftDir), `${slug}.brief`);
  rmSync(briefDir, { recursive: true, force: true });
  mkdirSync(briefDir, { recursive: true });
  return ["desktop", "phone"].map((shot) => {
    const copy = path.join(briefDir, `${slug}-${shot}.png`);
    copyFileSync(path.join(draftDir, `${shot}.png`), copy);
    return copy;
  });
}

export async function prepareDesignSystemSetup(
  input: DesignSystemSetupInput,
  options: {
    configDir: string;
    git?: GitRunner;
    guard?: WebsiteGuard;
    /** Renders a template's layout pictures (tests replace the Office renderer chain). */
    render?: RenderDeckPages;
  }
): Promise<DesignSystemSetupResult> {
  const name = input.name.trim();
  const empty = { brief: "", readOnlyPaths: [], files: [], warnings: [] };
  if (!name) {
    const { error, code } = refuse("name_required");
    return { success: false, ...empty, error, code };
  }

  const readOnlyPaths: string[] = [];
  const files: string[] = [];
  const warnings: string[] = [];
  const sources: string[] = [];

  for (const url of clean(input.githubUrls)) {
    const fetched = await fetchDesignSource(url, options);
    if (!fetched.ok) {
      warnings.push(`${url}: ${fetched.error}`);
      continue;
    }
    const { source } = fetched;
    readOnlyPaths.push(source.path);
    const at = [
      source.ref && `branch ${source.ref}`,
      source.commit && `commit ${source.commit.slice(0, 12)}`
    ]
      .filter(Boolean)
      .join(", ");
    sources.push(
      `- GitHub repository ${source.url}${at ? ` (${at})` : ""}, fetched to \`${source.path}\`: code. Extract the design tokens it defines (CSS custom properties, theme or Tailwind config, token JSON), the fonts it loads, the components it ships with their variants and states, and its logo and icon files.`
    );
    const components = await writeComponentsDraft(source.path, options.configDir, warnings);
    if (components) {
      readOnlyPaths.push(components.dir);
      sources.push(componentsSource(source.url, components));
    }
  }

  for (const url of clean(input.urls)) {
    const fetched = await fetchWebsiteSource(url, options);
    if (!fetched.ok) {
      warnings.push(`${url}: ${fetched.error}`);
      continue;
    }
    const { source } = fetched;
    readOnlyPaths.push(source.path);
    files.push(...websiteBriefFiles(source.path, source.slug));
    sources.push(
      `- Website ${source.url}, captured once (${new Date(source.fetchedAt).toISOString().slice(0, 10)}) into \`${source.path}\`: \`SOURCE.md\` says what was captured and what was not. \`extracted.json\` holds values measured from the rendered page — per element role (headings, paragraph, link, button, input, card), the palette by rendered area, type families and sizes, radii, spacing, shadows and the \`:root\` custom properties — plus \`logoCandidates\`; \`styles/\` has its own stylesheets and \`assets/\` the logo candidates. The desktop and phone screenshots are attached to the first message. Treat the measurements as evidence and judge roles (which color is the accent, which family is the display face) against the screenshots; say what you inferred. Do not copy the site's logos or imagery beyond what the user owns.`
    );
  }

  for (const folder of clean(input.folders)) {
    if (!isDirectory(folder)) {
      warnings.push(`${folder}: the folder no longer exists.`);
      continue;
    }
    readOnlyPaths.push(path.resolve(folder));
    sources.push(
      `- Local folder \`${path.resolve(folder)}\`: the user's files. Extract the same: tokens, fonts, components, logos and brand imagery, and any written brand or usage guidelines.`
    );
    const components = await writeComponentsDraft(
      path.resolve(folder),
      options.configDir,
      warnings
    );
    if (components) {
      readOnlyPaths.push(components.dir);
      sources.push(componentsSource(`\`${path.resolve(folder)}\``, components));
    }
  }

  for (const file of clean(input.figFiles)) {
    try {
      const draft = await writeFigDraft(file, options.configDir);
      readOnlyPaths.push(draft.dir);
      files.push(...draft.brief);
      warnings.push(...draft.warnings.map((warning) => `${path.basename(file)}: ${warning}`));
      sources.push(
        `- Figma file "${draft.title}" (\`${path.basename(file)}\`), read locally into \`${draft.dir}\`: \`tokens.css\` / \`tokens.json\` hold its color, text and effect styles and its variables (with their modes); roles such as \`--bg\` / \`--accent\` that the file does not name were derived from how its layers use the colors (README.md says which). README.md lists its pages and components; \`assets/\` holds its images (component images under \`assets/logos/\`). Treat the declared styles and variables as the source of truth and check the derived roles against the thumbnail. A .fig holds no font files.`
      );
    } catch (error) {
      warnings.push(`${path.basename(file)}: ${unknownErrorMessage(error)}`);
    }
  }

  for (const file of clean(input.officeFiles)) {
    try {
      const draft = await writeOfficeDraft(file, options.configDir, options.render);
      readOnlyPaths.push(draft.dir);
      files.push(...draft.brief);
      warnings.push(...draft.warnings.map((warning) => `${path.basename(file)}: ${warning}`));
      sources.push(
        `- PowerPoint template "${draft.title}" (\`${path.basename(file)}\`), read locally into \`${draft.dir}\`: the design system of the user's company deck. \`template/${path.basename(file)}\` is the template (a sample deck's without its slides) — the PowerPoint export builds on its masters, layouts, theme and logos, so never rewrite it. \`office-template.json\` lists every slide layout with its placeholders and their positions in percent of the slide; \`layouts/\` holds one picture per layout (the first ones are attached to the first message); \`tokens.css\` / \`tokens.json\` carry the theme's colors and fonts and \`assets/\` the pictures its masters and layouts use (logos). README.md says what could not carry over. When the file is a sample deck, \`components/\` and \`components.json\` hold each shown slide as an HTML snippet with a picture: curate them into a building kit (named components, when to use each, the styles they share as classes in \`components.css\` that work in a slide and in a flowing page) and keep the snippets, pictures and \`components.json\` unchanged in the result. Take the colors, type and logo from the theme and the layouts, and copy \`template/\`, \`office-template.json\` and \`layouts/\` unchanged into the result's design-system folder: decks made with this system declare those layouts, and the PowerPoint export builds on that template.`
      );
    } catch (error) {
      warnings.push(`${path.basename(file)}: ${unknownErrorMessage(error)}`);
    }
  }

  const assets = clean(input.assetFiles).filter((file) => {
    if (isFile(file)) return true;
    warnings.push(`${file}: the file no longer exists.`);
    return false;
  });
  files.push(...assets.map((file) => path.resolve(file)));
  if (assets.length > 0) {
    sources.push(
      `- Attached files (${assets.map((file) => path.basename(file)).join(", ")}): fonts, logos and images the user chose — use the font files for the system's @font-face rules and keep the logos as the system's logo assets.`
    );
  }
  if (files.length > ATTACHMENT_LIMITS.maxPerMessage) {
    warnings.push(
      `Only ${ATTACHMENT_LIMITS.maxPerMessage} files can be attached to the first message; ${files.length - ATTACHMENT_LIMITS.maxPerMessage} were left out.`
    );
    files.splice(ATTACHMENT_LIMITS.maxPerMessage);
  }

  const brief = [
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

  return { success: true, brief, readOnlyPaths, files, warnings };
}
