import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { checkpointSubjectPath } from "../sandbox-roots.js";
import { prepareHtmlArtifactContent } from "./artifact-html-prepare.js";
import {
  hasActionableArtifactQualityFindings,
  htmlQualityReport
} from "./artifact-html-quality.js";
import {
  createArtifactVersion,
  requireArtifactManifest,
  whiteboardSpecAbsPath,
  writeArtifactManifest,
  type ArtifactManifest,
  type ArtifactQualityReport
} from "./artifact-manifest.js";
import {
  artifactStateKey,
  inferArtifactTitle,
  inferArtifactTypeFromContent,
  resolveArtifactTemplate
} from "./artifact-page-identity.js";
import { embeddedSpec } from "./artifact-whiteboard-read.js";
import { declaredPageMedium, readDesignProjectFact, resolvePageMedium } from "./page-medium.js";
import { whiteboardSpecRelPath } from "../../whiteboard/whiteboard-spec.js";
import { truncate } from "../../utils/text-utils.js";

/**
 * Keep a page off its design's board, or put it back: the page's manifest
 * records it (`hiddenFromBoard`) and `saveArtifactContent` carries it through
 * every later write. The page's markup is not touched, no version is made. A
 * page that has no manifest yet gets the minimal one, built from the same
 * inference a save uses.
 */
export async function setArtifactBoardHidden(
  abs: string,
  rel: string,
  hidden: boolean
): Promise<ArtifactManifest> {
  const previous = await requireArtifactManifest(abs);
  if (previous && (previous.hiddenFromBoard === true) === hidden) return previous;
  const now = new Date().toISOString();
  const content = previous ? "" : await readFile(abs, "utf8");
  const manifest: ArtifactManifest = previous ?? {
    schemaVersion: 1,
    path: rel,
    entrypoint: rel,
    title: inferArtifactTitle(rel, content, undefined),
    type: inferArtifactTypeFromContent(rel, content),
    template: resolveArtifactTemplate(rel, undefined),
    createdAt: now,
    updatedAt: now,
    versions: []
  };
  // A record made now for a saved board must say so, or it reads as a plain page.
  if (!previous && existsSync(whiteboardSpecAbsPath(abs)) && (await embeddedSpec(abs)))
    manifest.spec = { kind: "whiteboard", schemaVersion: 1, path: whiteboardSpecRelPath(rel) };
  if (hidden) manifest.hiddenFromBoard = true;
  else delete manifest.hiddenFromBoard;
  await writeArtifactManifest(abs, manifest);
  return manifest;
}

export interface SaveArtifactOptions {
  mode: "created" | "updated" | "patched";
  title?: unknown;
  template?: unknown;
  sourcePrompt?: unknown;
  changeSummary?: unknown;
  checkpointManager?: { recordBeforeWrite(filePath: string): void } | undefined;
  /** Absolute paths of sidecar files versioned into the SAME version snapshot. */
  companionVersionFiles?: string[];
  /** Optional structured-spec pointer stamped onto the manifest. */
  manifestSpec?: ArtifactManifest["spec"];
  /**
   * Markup written by a deterministic renderer, not the model: its own spec
   * report replaces the model-markup HTML QA (which the model could never
   * satisfy through the spec).
   */
  rendererQuality?: ArtifactQualityReport;
}

/** The manifest a save leaves: identity carried over from the previous one, this save's facts on top. */
function buildSavedManifest(input: {
  rel: string;
  finalContent: string;
  options: SaveArtifactOptions;
  previousManifest: ArtifactManifest | null;
  version: Awaited<ReturnType<typeof createArtifactVersion>>;
  declared: ArtifactManifest["medium"] | null;
  type: ArtifactManifest["type"];
  stateKey: string | undefined;
  quality: ArtifactQualityReport | undefined;
}): ArtifactManifest {
  const { rel, finalContent, options, previousManifest, version, declared, type } = input;
  const now = new Date().toISOString();
  const manifest: ArtifactManifest = {
    schemaVersion: 1,
    path: rel,
    entrypoint: rel,
    title: inferArtifactTitle(rel, finalContent, options.title),
    type,
    template: resolveArtifactTemplate(rel, options.template, previousManifest?.template),
    createdAt: previousManifest?.createdAt ?? now,
    updatedAt: now,
    versions: [...(previousManifest?.versions ?? []), ...(version ? [version] : [])]
  };
  if (input.stateKey) {
    manifest.localStorageKey = previousManifest?.localStorageKey ?? input.stateKey;
  }
  if (type === "html") manifest.assetsDir = path.join(path.dirname(rel), "assets");
  if (typeof options.sourcePrompt === "string" && options.sourcePrompt.trim()) {
    manifest.sourcePrompt = truncate(options.sourcePrompt.trim(), 4_000, "");
  } else if (previousManifest?.sourcePrompt) {
    manifest.sourcePrompt = previousManifest.sourcePrompt;
  }
  if (typeof options.changeSummary === "string" && options.changeSummary.trim()) {
    manifest.changeSummary = truncate(options.changeSummary.trim(), 2_000, "");
  }
  if (declared) manifest.medium = declared;
  if (previousManifest?.hiddenFromBoard) manifest.hiddenFromBoard = true;
  if (options.manifestSpec) manifest.spec = options.manifestSpec;
  if (input.quality) manifest.quality = input.quality;
  return manifest;
}

function savedMessage(facts: {
  designPage: boolean;
  rendererOwned: boolean;
  needsFixes: boolean;
}): string {
  if (facts.designPage) return "Artifact saved. The preview shows it.";
  if (facts.rendererOwned) {
    return facts.needsFixes
      ? "Artifact saved. The quality report lists spec input that did not render as sent — fix the spec and call the same tool again if it matters to the user."
      : "Artifact saved.";
  }
  return facts.needsFixes
    ? "Artifact saved, but static QA still has findings. Fix the returned quality report before presenting this as complete."
    : "Artifact saved and static QA passed.";
}

/**
 * The content a save writes, and what the page is: a model-written plain page
 * gets the save-time fixes, a design page or renderer-owned markup is left as is.
 */
function prepareSavedPage(
  workspaceRoot: string,
  rel: string,
  content: string,
  rendererQuality: ArtifactQualityReport | undefined,
  previousManifest: ArtifactManifest | null
): {
  finalContent: string;
  autoFixes: string[];
  declared: ArtifactManifest["medium"] | null;
  designPage: boolean;
} {
  let finalContent = content;
  let autoFixes: string[] = [];
  const isHtml = inferArtifactTypeFromContent(rel, finalContent) === "html";
  // A page with a medium (a deck, a mockup, an email — set by its Design
  // project, its manifest or its marker) is the designer's markup, judged in
  // the preview: the save-time fixes for model-written pages do not apply to it.
  const declared =
    isHtml && !rendererQuality
      ? declaredPageMedium(previousManifest?.medium ?? null, content)
      : null;
  const designPage =
    !rendererQuality &&
    isHtml &&
    resolvePageMedium(readDesignProjectFact(workspaceRoot), declared) !== null;
  // Renderer-owned markup is final: the save-time fixes (viewport meta, icon
  // names, icon stylesheet) would corrupt an embedded spec/editor.
  if (isHtml && !rendererQuality && !designPage) {
    const prepared = prepareHtmlArtifactContent(finalContent);
    finalContent = prepared.content;
    autoFixes = prepared.autoFixes;
  }
  return { finalContent, autoFixes, declared, designPage };
}

/**
 * The single write site for the whole artifact family — create/update/patch
 * plus the whiteboard renderer. The checkpoint call
 * lives here rather than in each caller for that reason: `tool-effects.ts`
 * declares these tools `checkpointedBy: "handler"` because the destination is
 * only known after deliverable scoping, and this is where it becomes known.
 */
export async function saveArtifactContent(
  workspaceRoot: string,
  abs: string,
  rel: string,
  content: string,
  options: SaveArtifactOptions
) {
  // A save carries the manifest over; one that cannot be read stops it first.
  const previousManifest = await requireArtifactManifest(abs);
  // Before any mutation: an update/patch that overwrites a good artifact must
  // stay restorable via /rewind (workspace-relative, absolute in the library).
  options.checkpointManager?.recordBeforeWrite(checkpointSubjectPath(abs, workspaceRoot));
  const { finalContent, autoFixes, declared, designPage } = prepareSavedPage(
    workspaceRoot,
    rel,
    content,
    options.rendererQuality,
    previousManifest
  );

  const version = await createArtifactVersion(
    workspaceRoot,
    abs,
    typeof options.changeSummary === "string" ? options.changeSummary : undefined,
    options.companionVersionFiles
  );
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, finalContent, "utf8");
  const type = inferArtifactTypeFromContent(rel, finalContent);
  const stateKey =
    type === "html" ? (previousManifest?.localStorageKey ?? artifactStateKey(rel)) : undefined;
  const quality =
    options.rendererQuality ??
    (type === "html" && stateKey && !designPage
      ? htmlQualityReport(finalContent, rel, stateKey)
      : undefined);
  const manifest = buildSavedManifest({
    rel,
    finalContent,
    options,
    previousManifest,
    version,
    declared,
    type,
    stateKey,
    quality
  });
  await writeArtifactManifest(abs, manifest);
  const needsFixes = hasActionableArtifactQualityFindings(quality);
  return {
    success: true,
    path: rel,
    writtenPaths: [rel],
    bytes: Buffer.byteLength(finalContent, "utf8"),
    mode: options.mode,
    manifest,
    quality,
    needsFixes,
    valid: !needsFixes,
    message: savedMessage({
      designPage,
      rendererOwned: Boolean(options.rendererQuality),
      needsFixes
    }),
    versionCreated: version,
    ...(autoFixes.length > 0
      ? {
          autoFixes,
          autoFixNote:
            "These fixes are ALREADY APPLIED to the saved file. The artifact is complete — do not re-create or rewrite it because of them."
        }
      : {})
  };
}
