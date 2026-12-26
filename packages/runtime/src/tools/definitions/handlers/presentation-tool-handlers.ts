/**
 * create_presentation — PowerPoint (.pptx) from a compact JSON spec.
 * Word lives on create_document; Excel on create_spreadsheet.
 * Layout exclusivity / inventory: `presentation-spec-normalizer.ts`.
 */

import { readFile } from "node:fs/promises";
import { writeFileAtomicAsync } from "../../../utils/atomic-write.js";
import path from "node:path";

import {
  formatDroppedWarning,
  formatIgnoredWarning,
  officeFidelity,
  type OfficeDroppedItem,
  type OfficeIgnoredItem
} from "../../office-dropped.js";
import {
  applyIndexedPatch,
  appliedPatchReport,
  officePatchInsert,
  type OfficePatchApplied,
  readMutableOfficeSidecar,
  readOfficeRenderBaseline,
  replacedEditsNote,
  resolveOfficeMode,
  unappliedPatchNote,
  type OfficeMutateMode,
  saveOfficeSidecar
} from "../../office-sidecar.js";
import { markUnchangedWrite, unchangedWriteMessage } from "../../tool-effects.js";
import { coerceArray, coerceObject, titleFileStem } from "../../office-table-normalize.js";
import type {
  PresentationSpec,
  SlideSpec
} from "../../presentation/presentation-generator-types.js";
import { resolveDeliverableFileTarget } from "../../artifact/write-target.js";
import type { PathRedirect } from "../../../workspace/chat-deliverable-path-policy.js";
import { officeFiguresWarning } from "../../document/deliverable-figures-check.js";
import type { WorkspaceGrant } from "../../sandbox-roots.js";
import { resolveChartSources } from "../../chart/chart-source.js";
import { resolveOfficeTemplate } from "./office-template.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

import { truncate } from "../../../utils/text-utils.js";
export interface PresentationToolDeps {
  workspaceRoot: string;
  checkpointManager?: {
    recordBeforeWrite(filePath: string): void;
  };
  /** Workspace grants — default output target + image sources. */
  grants?: readonly WorkspaceGrant[];
}

const SLIDE_IGNORED_HINT =
  "One layout per slide — put table/quote/columns/image on their own slides.";

/** The result's warning sentence: the notes that say something, in order. */
function presentationWarning(notes: ReadonlyArray<string | undefined>): string {
  return notes.filter(Boolean).join(" ");
}

type PresentationModule = typeof import("../../presentation/presentation-spec-normalizer.js");
type DeckSpec = PresentationSpec;
type PresentationTemplate = Awaited<ReturnType<typeof resolveOfficeTemplate>>;

/** What `append` / `patch` made of the incoming slides and the notes it collected on the way. */
interface MergedDeck {
  incoming: DeckSpec;
  dropped: OfficeDroppedItem[];
  ignored: OfficeIgnoredItem[];
  patchDropped: OfficeDroppedItem[];
  patchApplied: OfficePatchApplied[];
}

/** Where the deck lands; `outputPath` is a host-side alias of `path`, the wire offers `path` only. */
function resolvePptxTarget(
  args: Record<string, unknown>,
  deps: PresentationToolDeps,
  mode: OfficeMutateMode
) {
  const title = typeof args.title === "string" ? truncate(args.title.trim(), 200, "") : "";
  const explicitPath =
    typeof args.path === "string" && args.path.trim()
      ? args.path.trim()
      : typeof args.outputPath === "string" && args.outputPath.trim()
        ? args.outputPath.trim()
        : "";
  const requestedPath =
    explicitPath || `presentations/${titleFileStem(title, "presentation")}.pptx`;
  const withExtension = requestedPath.toLowerCase().endsWith(".pptx")
    ? requestedPath
    : `${requestedPath}.pptx`;
  return resolveDeliverableFileTarget(
    withExtension,
    {
      workspaceRoot: deps.workspaceRoot,
      ...(deps.grants ? { grants: deps.grants } : {})
    },
    { explicit: Boolean(explicitPath), mode: mode === "create" ? "create" : "update" }
  );
}

/** The patch entries of a `patch` call; each slide is normalized, its drops tagged with the entry index. */
function slidePatchEntries(
  args: Record<string, unknown>,
  title: string | undefined,
  normalize: PresentationModule["normalizePresentationSpecDetailed"],
  notes: { dropped: OfficeDroppedItem[]; ignored: OfficeIgnoredItem[] }
) {
  return coerceArray(args.patch ?? args.patches).map((entry) => {
    const record = coerceObject(entry);
    const recap = record ? normalize({ title, slides: [record.slide ?? record] }) : null;
    if (recap) {
      const patchIndex = typeof record?.index === "number" ? record.index : 0;
      notes.dropped = [
        ...notes.dropped,
        ...recap.dropped.map((item) => ({ ...item, index: patchIndex }))
      ];
      notes.ignored = [
        ...notes.ignored,
        ...recap.ignored.map((item) => ({ ...item, index: patchIndex }))
      ];
    }
    const insert = officePatchInsert(record?.insert);
    const item = recap?.spec.slides[0];
    // The normalizer infers a layout from the fields sent ({title} → "title"); only an
    // explicit layout that differs makes a new slide — otherwise the slide keeps its own.
    const rawSlide = coerceObject(record?.slide) ?? record;
    const explicitLayout = typeof rawSlide?.layout === "string";
    return {
      index: typeof record?.index === "number" ? record.index : -1,
      delete: record?.delete === true,
      ...(insert ? { insert } : {}),
      ...(item
        ? {
            item,
            merge: (previous: SlideSpec): SlideSpec =>
              explicitLayout && item.layout !== previous.layout
                ? item
                : { ...previous, ...item, layout: previous.layout }
          }
        : {})
    };
  });
}

/** `append` / `patch`: the incoming slides merged into the spec stored beside the file. */
async function mergeIntoDeck(
  mode: OfficeMutateMode,
  target: ReturnType<typeof resolvePptxTarget>,
  parsed: ReturnType<PresentationModule["normalizePresentationSpecDetailed"]>,
  args: Record<string, unknown>,
  physicalRel: string
): Promise<{ error: string } | MergedDeck> {
  const { normalizePresentationSpecDetailed, overlayPptxMeta, presentationSlideInventory } =
    await import("../../presentation/presentation-spec-normalizer.js");
  let incoming = parsed.spec;
  const notes = { dropped: parsed.dropped, ignored: parsed.ignored };
  let patchDropped: OfficeDroppedItem[] = [];
  let patchApplied: OfficePatchApplied[] = [];
  const mutable = await readMutableOfficeSidecar<PresentationSpec>(
    target,
    "pptx",
    "create_presentation"
  );
  if ("error" in mutable) return { error: mutable.error };
  const { sidecar } = mutable;
  if (mode === "append") {
    incoming = {
      ...overlayPptxMeta(sidecar.spec, incoming, args),
      slides: [...sidecar.spec.slides, ...incoming.slides],
      outputPath: physicalRel
    };
  } else {
    const patches = slidePatchEntries(
      args,
      incoming.title,
      normalizePresentationSpecDetailed,
      notes
    );
    const patched = applyIndexedPatch(
      sidecar.spec.slides,
      patches,
      "slide",
      (slide) => presentationSlideInventory([slide])[0]?.preview
    );
    patchDropped = patched.dropped;
    patchApplied = patched.applied;
    notes.dropped = [...notes.dropped, ...patched.dropped];
    incoming = {
      ...overlayPptxMeta(sidecar.spec, incoming, args),
      slides: patched.items,
      outputPath: physicalRel
    };
  }
  const recap = normalizePresentationSpecDetailed(incoming);
  return {
    incoming: recap.spec,
    dropped: [...notes.dropped, ...recap.dropped],
    ignored: [...notes.ignored, ...recap.ignored],
    patchDropped,
    patchApplied
  };
}

/** The template's colors and fonts under the deck's own theme. */
function withTemplateTheme(
  incoming: DeckSpec,
  template: Exclude<PresentationTemplate, { error: string }>
): DeckSpec {
  if (!(template.ref && template.parts && typeof incoming.theme !== "string")) return incoming;
  const t = template.parts.theme;
  return {
    ...incoming,
    template: template.ref,
    theme: {
      ...(t.accent ? { accent: t.accent } : {}),
      ...(t.accentSecondary ? { accentSecondary: t.accentSecondary } : {}),
      ...(t.text ? { textColor: t.text } : {}),
      ...(t.background ? { background: t.background } : {}),
      ...(t.headingFont ? { headingFont: t.headingFont } : {}),
      ...(t.bodyFont ? { bodyFont: t.bodyFont } : {}),
      ...(incoming.theme ?? {})
    }
  };
}

/** A template deck: the slides move onto its masters / layouts / backgrounds (not only its colors). */
async function applyTemplateMasters(
  targetAbs: string,
  templateAbs: string | undefined
): Promise<string> {
  if (!(templateAbs && /\.(pptx|potx|pptm|potm)$/i.test(templateAbs))) return "";
  const { applyPptxTemplateMaster } = await import("../../office-edit/pptx-template-master.js");
  try {
    const { bytes, outcome } = await applyPptxTemplateMaster(
      await readFile(targetAbs),
      await readFile(templateAbs)
    );
    await writeFileAtomicAsync(targetAbs, bytes, { followSymlinks: true });
    return `Built on the template's masters (layout ${outcome.layout}${outcome.scaled ? ", shapes scaled to its slide size" : ""}).`;
  } catch (error) {
    return `The template's masters could not be applied (${unknownErrorMessage(error)}); its colors and fonts were used.`;
  }
}

/** What one create_presentation write produced, for the result the model reads. */
interface PptxWriteOutcome {
  mode: OfficeMutateMode;
  target: { rel: string; abs: string; redirect?: PathRedirect };
  incoming: DeckSpec;
  incomingCount: number;
  dropped: OfficeDroppedItem[];
  ignored: OfficeIgnoredItem[];
  patchDropped: OfficeDroppedItem[];
  patchApplied: OfficePatchApplied[];
  replacedNote: string;
  templateNote: string;
  result: { outputPath: string; slideCount: number };
  unchanged: boolean;
}

/** The `create_presentation` result JSON: counts, fidelity and the message. */
async function presentationWriteResult(
  args: Record<string, unknown>,
  o: PptxWriteOutcome
): Promise<string> {
  const { presentationSlideInventory } =
    await import("../../presentation/presentation-spec-normalizer.js");
  const { mode, target, incoming, dropped, ignored, result, unchanged, patchApplied } = o;
  const warning = presentationWarning([
    o.replacedNote,
    unappliedPatchNote(mode, args),
    formatDroppedWarning(dropped),
    formatIgnoredWarning(ignored, { unit: "slide", hint: SLIDE_IGNORED_HINT }),
    o.templateNote,
    await officeFiguresWarning(target.abs)
  ]);
  const requestedSlides =
    mode === "patch"
      ? coerceArray(args.patch ?? args.patches).length
      : coerceArray(args.slides).length;
  const applied = mode === "patch" ? requestedSlides - o.patchDropped.length : o.incomingCount;
  const inventory = presentationSlideInventory(incoming.slides);
  const patchReport = appliedPatchReport(patchApplied, "slide");
  return JSON.stringify(
    markUnchangedWrite(
      {
        success: true,
        outputPath: result.outputPath,
        path: target.rel,
        ...(target.redirect ? { path_redirected: target.redirect } : {}),
        writtenPaths: [target.rel],
        slideCount: result.slideCount,
        mode,
        status: dropped.length > 0 ? "partial" : "ok",
        dropped,
        ignored,
        inventory,
        ...patchReport.fields,
        mutate: {
          requested: requestedSlides,
          applied,
          total: incoming.slides.length
        },
        _fidelity: {
          ...officeFidelity({ slides: requestedSlides }, { slides: applied }, dropped),
          total: { slides: incoming.slides.length }
        },
        ...(warning ? { warning } : {}),
        message: unchanged
          ? `${unchangedWriteMessage(target.rel)}${warning ? ` WARNING: ${warning}` : ""}`
          : `Presentation saved to ${result.outputPath} (${result.slideCount} slides)${mode === "append" ? ` — appended ${applied}, total ${incoming.slides.length}` : ""}.${patchReport.sentence}${warning ? ` WARNING: ${warning}` : ""} Use inventory[].index with mode "patch" to replace/delete/insert.`
      },
      unchanged
    )
  );
}

/** Dispatch create_presentation. Returns null when `name` is not handled here. */
export async function handlePresentationTool(
  name: string,
  args: Record<string, unknown>,
  deps: PresentationToolDeps
): Promise<string | null> {
  if (name !== "create_presentation") return null;
  const fail = (error: string) => JSON.stringify({ success: false, error });

  try {
    const mode = resolveOfficeMode(args.mode, args);
    const target = resolvePptxTarget(args, deps, mode);
    // Mokun-store outputs keep a workspace-relative outputPath in the spec;
    // working-folder outputs are written by absolute target below.
    const physicalRel = target.inWriteGrant
      ? path.basename(target.abs)
      : path.relative(deps.workspaceRoot, target.abs);

    const { generatePresentation } = await import("../../presentation/presentation-generator.js");
    const { normalizePresentationSpecDetailed } =
      await import("../../presentation/presentation-spec-normalizer.js");

    await resolveChartSources(args, ["slides", "patch", "patches"], {
      workspaceRoot: deps.workspaceRoot,
      grants: deps.grants ?? []
    });
    const parsed = normalizePresentationSpecDetailed({
      title: typeof args.title === "string" ? args.title : "Presentation",
      slides: args.slides,
      outputPath: physicalRel,
      ...(typeof args.author === "string" ? { author: args.author } : {}),
      ...(typeof args.company === "string" ? { company: args.company } : {}),
      ...(typeof args.themePreset === "string" ? { themePreset: args.themePreset } : {}),
      ...(args.theme && (typeof args.theme === "object" || typeof args.theme === "string")
        ? { theme: args.theme }
        : {}),
      ...(args.slideNumber === true ? { slideNumber: true } : {})
    });
    let deck: MergedDeck = {
      incoming: parsed.spec,
      dropped: parsed.dropped,
      ignored: parsed.ignored,
      patchDropped: [],
      patchApplied: []
    };
    const incomingCount = deck.incoming.slides.length;

    if (mode === "append" || mode === "patch") {
      const merged = await mergeIntoDeck(mode, target, parsed, args, physicalRel);
      if ("error" in merged) return fail(merged.error);
      deck = merged;
    }

    if (deck.incoming.slides.length === 0) {
      return fail(
        "create_presentation needs at least one recoverable slide. Pass `slides` as an array of slide objects, or a JSON-stringified array."
      );
    }

    const template = await resolveOfficeTemplate(args.template, deck.incoming.template, {
      workspaceRoot: deps.workspaceRoot,
      grants: deps.grants ?? []
    });
    if ("error" in template) return fail(template.error);
    const incoming = withTemplateTheme(deck.incoming, template);
    const baseline = await readOfficeRenderBaseline(target);
    const replacedNote = mode === "create" ? replacedEditsNote(baseline) : "";
    const result = await generatePresentation(incoming, deps.workspaceRoot, {
      ...(deps.checkpointManager ? { checkpointManager: deps.checkpointManager } : {}),
      ...(deps.grants ? { grants: deps.grants } : {}),
      output: { abs: target.abs, rel: target.rel, checkpointPath: target.checkpointPath }
    });
    const templateNote = await applyTemplateMasters(target.abs, template.abs);
    const { unchanged } = await saveOfficeSidecar(
      target,
      "pptx",
      incoming,
      deps.checkpointManager,
      baseline
    );
    return await presentationWriteResult(args, {
      mode,
      target,
      incoming,
      incomingCount,
      dropped: deck.dropped,
      ignored: deck.ignored,
      patchDropped: deck.patchDropped,
      patchApplied: deck.patchApplied,
      replacedNote,
      templateNote,
      result,
      unchanged
    });
  } catch (e: unknown) {
    return fail(unknownErrorMessage(e));
  }
}
