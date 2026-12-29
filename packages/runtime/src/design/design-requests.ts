import { readFile } from "node:fs/promises";
import path from "node:path";

import { rasterizeHtml } from "../tools/browser-verify/render-export.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";
import { designStrings, type DesignStrings } from "./design-locale-strings.js";
import { MAX_DRIFT_NAMES } from "./design-system-drift.js";
import { formatDesignViewState, type DesignViewState } from "./design-view-state.js";

/**
 * Requests the Design tab's preview bar makes of the chat that owns a page —
 * worded here once for every client, in the user's language
 * (`design-locale-strings.ts`), and sent as an ordinary user message: the
 * user sees a plain sentence about "this design", never a file path or harness
 * vocabulary. What the model needs beyond that sentence — the exact page ref,
 * where new pages go, "report only" — travels as a page reference in the one
 * attachment registry (`admitReference`): a reference chip in every client, a
 * Markdown document for the model. An improvement carries the rendered page,
 * so the model judges what the user sees, not only the markup. Every request
 * also carries what the viewer shows (`design-view-state.ts`) on the page line
 * of its reference.
 */

export type DesignActionKind = "improve" | "blend" | "restyle" | "variant";

export const DESIGN_ACTION_KINDS: readonly DesignActionKind[] = [
  "improve",
  "blend",
  "restyle",
  "variant"
];

export function isDesignActionKind(value: unknown): value is DesignActionKind {
  return (DESIGN_ACTION_KINDS as readonly unknown[]).includes(value);
}

/** Kinds that send the rendered page along, so the model sees what the user sees. */
export function designActionAttachesRender(kind: DesignActionKind): boolean {
  return kind === "improve";
}

/** What a second version differs in (`variant`). */
export type DesignVariantAxis = "layout" | "colors" | "type" | "free";

const VARIANT_SENTENCES: Record<DesignVariantAxis, keyof DesignStrings> = {
  layout: "variantLayout",
  colors: "variantColors",
  type: "variantType",
  free: "variantFree"
};

export function isDesignVariantAxis(value: unknown): value is DesignVariantAxis {
  return typeof value === "string" && Object.hasOwn(VARIANT_SENTENCES, value);
}

/** What a `variant` request carries: the axis and the user's own words, if any. */
export interface DesignVariantWish {
  differ: DesignVariantAxis;
  message?: string | undefined;
}

/**
 * The sentence the user sees in the chat (and the model reads as the
 * request), in the user's language (`design-locale-strings.ts`). A `variant`
 * names what differs and ends in the user's own words.
 */
export function designActionMessage(
  kind: DesignActionKind,
  strings: DesignStrings = designStrings(),
  wish?: DesignVariantWish
): string {
  if (kind !== "variant") return strings[kind];
  const sentence = strings[VARIANT_SENTENCES[wish?.differ ?? "free"]];
  const own = wish?.message?.trim();
  return own ? `${sentence}\n\n${own}` : sentence;
}

/** What the new page has to differ in, as the reference words it. */
const VARIANT_AXES: Record<DesignVariantAxis, string> = {
  layout: "its layout: composition, order, grid and density",
  colors: "its colors: palette, grounds, accent and contrast",
  type: "its typography: typefaces, scale, weights and rhythm",
  free: "one direction of your choice that is visible at first sight"
};

function variantDetails(folder: string, differ: DesignVariantAxis): string[] {
  return [
    `Write a second version as a new page in \`${folder}/\`. Keep the content and the purpose, and make it differ clearly in ${VARIANT_AXES[differ]}.`,
    "Give it a <title> of its own that names the difference. Leave this page unchanged."
  ];
}

/** The components and tokens a design system's source changed (`design-system-drift.ts` `SystemDrift`), as a `restyle` request names them. */
export interface RestyleChanges {
  components: string[];
  tokens: string[];
}

/** The changed names a client sent with a `restyle` request; null when it named none. */
export function parseRestyleChanges(value: unknown): RestyleChanges | null {
  const record = asRecord(value);
  if (!record) return null;
  const names = (list: unknown): string[] =>
    (Array.isArray(list) ? list : [])
      .filter((name): name is string => typeof name === "string" && name.trim().length > 0)
      .slice(0, MAX_DRIFT_NAMES);
  const changed = { components: names(record.components), tokens: names(record.tokens) };
  return changed.components.length + changed.tokens.length > 0 ? changed : null;
}

/** One page a request names, as the runtime resolved it. */
export interface DesignRequestPage {
  /** Session ref (`artifacts/<folder>/<page>.html`), relative to its chat's folder. */
  ref: string;
  absolutePath: string;
  title?: string;
}

/** The chip's label: the page's own title, else its file name. */
export function designPageLabel(page: DesignRequestPage): string {
  return page.title?.trim() || path.basename(page.ref);
}

/**
 * Where a review finds its rubric: the page's design skill, which a design
 * project has open and a plain chat only opens through `get_artifact_craft`.
 */
const CRITIQUE_RUBRIC =
  "the critique rubric of the page's design skill: `references/critique.md`, read with `read_skill_file` (skill_id from the `get_artifact_craft` result), or call `get_artifact_craft` with the page's medium first when that skill is not open yet; a page whose medium has no skill is judged without a rubric";

/** What a `restyle` asks beyond the user's sentence: rebuild against the changed parts, keep the content. */
function restyleDetails(folder: string, changed: RestyleChanges | null | undefined): string[] {
  const named = (label: string, names: readonly string[] | undefined): string[] =>
    names && names.length > 0
      ? [`- ${label}: ${names.map((name) => `\`${name}\``).join(", ")}`]
      : [];
  return [
    "The design's system changed after its pages were written. Rebuild this page, and every other page in the design that still uses the changed parts, against the system as it is now:",
    ...named("Changed components (`data-component` ids)", changed?.components),
    ...named("Changed tokens (CSS custom properties)", changed?.tokens),
    `Read the current tokens and components from the design's system before editing; edit each page in place (this page lives in \`${folder}/\`). Keep the pages' content, structure and copy; change only what the new styles and components require.`,
    "Say briefly which pages you updated."
  ];
}

/**
 * The model-facing details of a request, admitted as the page reference: the
 * exact files, and the constraints the user's sentence leaves implicit.
 */
export function designActionReferenceMarkdown(
  kind: DesignActionKind,
  page: DesignRequestPage,
  other?: DesignRequestPage,
  extra: {
    view?: DesignViewState | null;
    changed?: RestyleChanges | null;
    differ?: DesignVariantAxis | null;
  } = {}
): string {
  const describe = (entry: DesignRequestPage): string =>
    `\`${entry.ref}\`${entry.title ? ` — “${entry.title}”` : ""} (absolute: \`${entry.absolutePath}\`)`;
  const folder = path.posix.dirname(page.ref);
  const details: Record<DesignActionKind, string[]> = {
    improve: [
      `Judge the attached render as well as the markup (use ${CRITIQUE_RUBRIC}), then edit this page in place.`,
      "Say briefly what you changed and why."
    ],
    blend: [
      `Write the blend as a new page in \`${folder}/\` with its own <title>. Keep both pages unchanged.`
    ],
    restyle: restyleDetails(folder, extra.changed),
    variant: variantDetails(folder, extra.differ ?? "free")
  };
  const view = formatDesignViewState(extra.view);
  return [
    "# Design page the user is asking about",
    "",
    "The page open in the Design preview. Relative paths start in this chat's folder; the absolute path is exact.",
    "",
    `- Page: ${describe(page)}${view ? ` — ${view}` : ""}`,
    ...(other ? [`- Second page: ${describe(other)}`] : []),
    "",
    ...details[kind],
    ""
  ].join("\n");
}

/** Viewport the review screenshot renders at (the pane's desktop default). */
const REVIEW_VIEWPORT = { width: 1280, height: 800 };

/** `work`'s result, or null as soon as the caller gives up (the render itself runs to its own end). */
function untilAborted<T>(
  work: Promise<T | null>,
  signal: AbortSignal | undefined
): Promise<T | null> {
  if (!signal) return work;
  if (signal.aborted) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const stop = (): void => resolve(null);
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** The page rendered as the user sees it at desktop width, whole height; null without Chromium or once `signal` aborts. */
export async function renderPageForReview(
  pageAbs: string,
  raster: typeof rasterizeHtml = rasterizeHtml,
  signal?: AbortSignal
): Promise<Buffer | null> {
  try {
    if (signal?.aborted) return null;
    const html = await readFile(pageAbs, "utf8");
    return await untilAborted(
      raster(html, {
        ...REVIEW_VIEWPORT,
        fullPage: true,
        type: "png",
        baseDir: path.dirname(pageAbs)
      }),
      signal
    );
  } catch (error) {
    noteSuppressedError("design-requests.render-review", error, "best-effort");
    return null;
  }
}
