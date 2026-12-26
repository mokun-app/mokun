import { statSync } from "node:fs";
import path from "node:path";

import { ATTACHMENT_LIMITS } from "../attachments/attachment-limits.js";
import type { GitRunner } from "../skills/registry/github-repo-fetch.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { refuse, type DesignDepsResult } from "./design-error.js";
import type { RenderDeckPages } from "./design-system-office-render.js";
import { fetchDesignSource, fetchWebsiteSource } from "./design-sources.js";
import {
  assetsSourceLine,
  componentsSource,
  figSourceLine,
  folderSourceLine,
  githubSourceLine,
  officeSourceLine,
  setupBrief,
  websiteSourceLine
} from "./design-sources-brief.js";
import {
  websiteBriefFiles,
  writeComponentsDraft,
  writeFigDraft,
  writeOfficeDraft,
  type Draft
} from "./design-sources-drafts.js";
import type { WebsiteGuard } from "./design-website-fetch.js";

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

const isDirectory = (file: string) =>
  statSync(file, { throwIfNoEntry: false })?.isDirectory() === true;
const isFile = (file: string) => statSync(file, { throwIfNoEntry: false })?.isFile() === true;

const clean = (list: readonly string[] | undefined): string[] => [
  ...new Set((list ?? []).map((entry) => entry.trim()).filter(Boolean))
];

interface SetupOptions {
  configDir: string;
  git?: GitRunner;
  guard?: WebsiteGuard;
  /** Renders a template's layout pictures (tests replace the Office renderer chain). */
  render?: RenderDeckPages;
}

/** What the sources add to the project being set up, filled source by source. */
interface Collected {
  readOnlyPaths: string[];
  files: string[];
  warnings: string[];
  /** One line of the brief each. */
  sources: string[];
}

/** The components draft of a code source, added beside it; `source` is how the brief names the source. */
async function addComponents(
  dir: string,
  source: string,
  configDir: string,
  out: Collected
): Promise<void> {
  const components = await writeComponentsDraft(dir, configDir, out.warnings);
  if (components) {
    out.readOnlyPaths.push(components.dir);
    out.sources.push(componentsSource(source, components));
  }
}

async function addGithubSources(
  urls: readonly string[],
  options: SetupOptions,
  out: Collected
): Promise<void> {
  for (const url of urls) {
    const fetched = await fetchDesignSource(url, options);
    if (!fetched.ok) {
      out.warnings.push(`${url}: ${fetched.error}`);
      continue;
    }
    const { source } = fetched;
    out.readOnlyPaths.push(source.path);
    out.sources.push(githubSourceLine(source));
    await addComponents(source.path, source.url, options.configDir, out);
  }
}

async function addWebsiteSources(
  urls: readonly string[],
  options: SetupOptions,
  out: Collected
): Promise<void> {
  for (const url of urls) {
    const fetched = await fetchWebsiteSource(url, options);
    if (!fetched.ok) {
      out.warnings.push(`${url}: ${fetched.error}`);
      continue;
    }
    const { source } = fetched;
    out.readOnlyPaths.push(source.path);
    out.files.push(...websiteBriefFiles(source.path, source.slug));
    out.sources.push(websiteSourceLine(source));
  }
}

async function addFolderSources(
  folders: readonly string[],
  configDir: string,
  out: Collected
): Promise<void> {
  for (const folder of folders) {
    if (!isDirectory(folder)) {
      out.warnings.push(`${folder}: the folder no longer exists.`);
      continue;
    }
    out.readOnlyPaths.push(path.resolve(folder));
    out.sources.push(folderSourceLine(path.resolve(folder)));
    await addComponents(path.resolve(folder), `\`${path.resolve(folder)}\``, configDir, out);
  }
}

/** Read each file into a draft folder; one that cannot be read is a warning. */
async function addFileDrafts(
  files: readonly string[],
  write: (file: string) => Promise<Draft>,
  line: (file: string, draft: Draft) => string,
  out: Collected
): Promise<void> {
  for (const file of files) {
    try {
      const draft = await write(file);
      out.readOnlyPaths.push(draft.dir);
      out.files.push(...draft.brief);
      out.warnings.push(...draft.warnings.map((warning) => `${path.basename(file)}: ${warning}`));
      out.sources.push(line(file, draft));
    } catch (error) {
      out.warnings.push(`${path.basename(file)}: ${unknownErrorMessage(error)}`);
    }
  }
}

/** Asset files pass through as brief files. */
function addAssetFiles(listed: readonly string[], out: Collected): void {
  const assets = listed.filter((file) => {
    if (isFile(file)) return true;
    out.warnings.push(`${file}: the file no longer exists.`);
    return false;
  });
  out.files.push(...assets.map((file) => path.resolve(file)));
  if (assets.length > 0) out.sources.push(assetsSourceLine(assets));
}

/** Cut the brief files to what one message carries. */
function capAttachments(files: string[], warnings: string[]): void {
  if (files.length > ATTACHMENT_LIMITS.maxPerMessage) {
    warnings.push(
      `Only ${ATTACHMENT_LIMITS.maxPerMessage} files can be attached to the first message; ${files.length - ATTACHMENT_LIMITS.maxPerMessage} were left out.`
    );
    files.splice(ATTACHMENT_LIMITS.maxPerMessage);
  }
}

export async function prepareDesignSystemSetup(
  input: DesignSystemSetupInput,
  options: SetupOptions
): Promise<DesignSystemSetupResult> {
  const name = input.name.trim();
  const empty = { brief: "", readOnlyPaths: [], files: [], warnings: [] };
  if (!name) {
    const { error, code } = refuse("name_required");
    return { success: false, ...empty, error, code };
  }

  const out: Collected = { readOnlyPaths: [], files: [], warnings: [], sources: [] };
  const { configDir } = options;
  await addGithubSources(clean(input.githubUrls), options, out);
  await addWebsiteSources(clean(input.urls), options, out);
  await addFolderSources(clean(input.folders), configDir, out);
  await addFileDrafts(
    clean(input.figFiles),
    (file) => writeFigDraft(file, configDir),
    figSourceLine,
    out
  );
  await addFileDrafts(
    clean(input.officeFiles),
    (file) => writeOfficeDraft(file, configDir, options.render),
    officeSourceLine,
    out
  );
  addAssetFiles(clean(input.assetFiles), out);
  const { readOnlyPaths, files, warnings, sources } = out;
  capAttachments(files, warnings);
  const brief = setupBrief(name, input, sources);

  return { success: true, brief, readOnlyPaths, files, warnings };
}
