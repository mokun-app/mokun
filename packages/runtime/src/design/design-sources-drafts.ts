/**
 * The draft folders a design-system setup writes under `<configDir>/design-sources/`
 * (Figma, PowerPoint, component drafts) and the copies that go with the first message.
 */

import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { unknownErrorMessage } from "../utils/unknown-error.js";
import type { DesignWarning } from "./design-warning.js";
import { readFigImport, withTokensStylesheet } from "./design-system-import.js";
import { codeAndNativeComponentFiles } from "./design-system-code-and-native.js";
import { frameworksOf } from "./code-components/framework.js";
import { readOfficeImport } from "./design-system-office.js";
import type { RenderDeckPages } from "./design-system-office-render.js";
import { OFFICE_TEMPLATE_FILE } from "./project-office-template.js";
import { designSourcesDir } from "./design-sources.js";
import type { ComponentsDraft } from "./design-sources-brief.js";
import { trimEnds } from "../utils/char-trim.js";

/**
 * Layout pictures of a PowerPoint template that go to the first message beside
 * its notes and catalog: the layouts a deck starts from come first, the
 * catalog names the rest. Each is a small PNG; a message carries few files.
 * @provenance design
 */
const OFFICE_BRIEF_LAYOUT_PICTURES = 3;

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

export interface Draft {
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
export async function writeFigDraft(file: string, configDir: string): Promise<Draft> {
  return writeDraft("figma", file, configDir, await readFigImport(file), [
    ["tokens.css", "tokens.css"],
    ["README.md", "figma.md"],
    ["preview/thumbnail.png", "thumbnail.png"]
  ]);
}

/** A PowerPoint template's notes, layout catalog and its first layout pictures. */
export async function writeOfficeDraft(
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

/**
 * The components draft of a code source: the React, Svelte and Vue components found in it as
 * a design system's components, or null when the source has none (or reading
 * it failed — the model still reads the source itself).
 */
export async function writeComponentsDraft(
  dir: string,
  configDir: string,
  warnings: string[]
): Promise<ComponentsDraft | null> {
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
export function websiteBriefFiles(draftDir: string, slug: string): string[] {
  const briefDir = path.join(path.dirname(draftDir), `${slug}.brief`);
  rmSync(briefDir, { recursive: true, force: true });
  mkdirSync(briefDir, { recursive: true });
  return ["desktop", "phone"].map((shot) => {
    const copy = path.join(briefDir, `${slug}-${shot}.png`);
    copyFileSync(path.join(draftDir, `${shot}.png`), copy);
    return copy;
  });
}
