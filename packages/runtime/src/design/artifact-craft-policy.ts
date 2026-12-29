/**
 * Artifact craft plane — abstract information-design doctrine per family.
 *
 * Not an HTML template: principles, layout recipes, and anti-patterns the model
 * applies when it writes a page or fills a renderer's spec. Served only on
 * demand by `get_artifact_craft`, never in the system prompt, so local-model
 * prompts stay lean. The whiteboard doctrine documents its renderer's spec and
 * lives beside it in `tools/`; the page families are held in `agent/`.
 */

import { asScalarString } from "../utils/unknown-record.js";
import { escapeRegExp } from "../utils/literal-string.js";
import {
  DASHBOARD_CRAFT_DOCTRINE,
  PLANNER_CRAFT_DOCTRINE,
  TRACKER_CRAFT_DOCTRINE
} from "./artifact-craft-page-doctrine.js";
import { PAGE_DRAFTING_RULE } from "./page-drafting-rule.js";
import { EDIT_DOCUMENT_CRAFT_DOCTRINE } from "../tools/definitions/edit-op-signatures.js";
import { WHITEBOARD_CRAFT_DOCTRINE } from "../whiteboard/whiteboard-craft.js";

const CRAFT_FAMILY_TITLES = {
  dashboard: "Dashboard / analytics",
  planner: "Planner / itinerary / guide",
  tracker: "Tracker / workbench",
  whiteboard: "Whiteboard",
  html_presentation: "HTML presentation / slides",
  interactive_page: "Interactive page / tool / landing",
  print_page: "Printed page / designed document (HTML)",
  document: "Word document / paper",
  edit_ops: "Op signatures for editing an existing Word / Excel / PowerPoint / PDF file"
} as const;

export type ArtifactCraftFamily = keyof typeof CRAFT_FAMILY_TITLES;

export const ARTIFACT_CRAFT_FAMILIES = Object.keys(CRAFT_FAMILY_TITLES) as ArtifactCraftFamily[];

const FAMILY_ALIASES: Record<string, ArtifactCraftFamily> = {
  "dashboard-html": "dashboard",
  analytics: "dashboard",
  kpi: "dashboard",
  "planner-html": "planner",
  itinerary: "planner",
  "tracker-html": "tracker",
  workbench: "tracker",
  white_board: "whiteboard",
  presentation: "html_presentation",
  slides: "html_presentation",
  deck: "html_presentation",
  interactive: "interactive_page",
  page: "interactive_page",
  landing: "interactive_page",
  tool: "interactive_page",
  // Design tab output types (tools/artifact/design-project.ts) resolve to the existing doctrine.
  website: "interactive_page",
  prototype: "interactive_page",
  mockup: "interactive_page",
  app_mockup: "interactive_page",
  wireframe: "whiteboard",
  design_system: "interactive_page",
  // A research report is read and cited, not operated: the printed-page doctrine.
  research: "print_page",
  animation: "interactive_page",
  object_3d: "interactive_page",
  resume: "print_page",
  html_email: "interactive_page",
  color_type: "interactive_page",
  blank: "interactive_page",
  // An `auto` project has no medium yet; the chosen type's skill names its own family.
  auto: "interactive_page",
  printed_page: "print_page",
  print: "print_page",
  editorial: "print_page",
  // `document` names the Word family. Where the Word renderer is not offered (a
  // Design tab project), the same words resolve to the printed HTML page —
  // `resolveCraftFamilyForSurface`.
  word: "document",
  docx: "document",
  paper: "document",
  edit_document: "edit_ops",
  office_edit: "edit_ops"
};

type SpecRendererFamily = "whiteboard";

const SPEC_RENDERER_DOCTRINE: Record<SpecRendererFamily, string> = {
  whiteboard: WHITEBOARD_CRAFT_DOCTRINE
};

const CRAFT_DOCTRINE: Record<Exclude<ArtifactCraftFamily, SpecRendererFamily>, string> = {
  dashboard: DASHBOARD_CRAFT_DOCTRINE,
  planner: PLANNER_CRAFT_DOCTRINE,
  tracker: TRACKER_CRAFT_DOCTRINE,
  edit_ops: EDIT_DOCUMENT_CRAFT_DOCTRINE,

  html_presentation: `# HTML presentation craft

## Job
A standalone storytelling/slide experience. **Topic decides** type, color, imagery, and motion — do not default to Mokun dashboard beige/chrome unless asked.

## Hierarchy
1. **Hook** — brand or topic at hero scale.
2. **Beats** — one idea per section/slide.
3. **Evidence** — concrete examples, figures, or images.
4. **Close** — takeaway or ask.

## Interaction rules
- Navigation that works. A slide stage a skill supplies already handles buttons, keys and print — add none there; a freeform page needs visible prev/next or section links and Left/Right keys.
- Useful alt text; no dead controls.

## Anti-patterns
- Dashboard KPI strips on a keynote story
- Purple-gradient AI-slop decks with no topic voice
- Slides that are walls of bullet text without a visual anchor
- Navigation that does not move

## Done check
Mute the prose: the sequence of visuals alone should still tell the story arc.`,

  interactive_page: `# Interactive page craft

## Job
One focused standalone experience for the user's actual task (tool, landing, form, prototype).

## Hierarchy
1. **Promise** — what this page does, above the fold.
2. **Primary action** — the control or flow that fulfills it.
3. **Support** — only the copy/inputs needed to succeed.
4. **Feedback** — visible results, validation, or next step.

## Layout geometry (abstract)
- Parents that position children with \`top\`/\`bottom\`/\`absolute\` need an explicit stack height or a clear \`bottom\` chain — do not assume the viewport alone anchors flowers, stems, or cards.
- Decorative layers (particles, sky canvas, overlays) use \`pointer-events: none\` when they must not steal clicks from primary controls.
- Prefer a **ground band** (content anchored near the bottom third or a defined stage) over placing interactive content only in a full-bleed sky.
- Overlapping abs boxes: name the stacking context (\`z-index\` + containing block) once; avoid fighting transforms.

## Build path (chunk + observe)
1. Skeleton + CSS anchors (structure, ground band, layers).
2. One primary interaction wired end-to-end.
3. \`workspace_browser_verify\` with clicks / \`post_click_evaluate\` (screenshots optional — user paste or \`mode:"inspect"\` when vision helps).
4. Polish, then re-verify the same interaction if behavior changed.

## Interaction rules
- Semantic HTML; labels and \`:focus-visible\` on controls.
- Every visible control works or clearly explains why disabled.
- Preserve existing state keys when editing.
- Responsive without horizontal trap scroll.

## Anti-patterns
- Generic dashboard chrome when analytics is not the job
- Card soup with no primary action
- Non-functional buttons and \`href="#\`
- 700-line one-shot HTML then blind CSS guesses

## Done check
A new user can complete the main job without reading a README. Prefer console/assert verify (or a user-attached screenshot) over syntax-only smoke.`,

  print_page: `# Printed page craft (HTML)

## Job
A designed document in one HTML file — report, one-pager, guide, paper, résumé — that reads well on screen and prints cleanly to PDF. Editorial typography carries it; there is no app chrome.

## Hierarchy
1. **Title block** — title, one-line standfirst, author/date/version where they matter.
2. **Orientation** — for more than a few pages: a short summary and an anchored contents list.
3. **Body** — sections with numbered or clearly levelled headings; one idea per paragraph.
4. **Evidence** — figures and tables with captions and sources, placed next to the text that cites them.
5. **Back matter** — notes, references, appendix.

## Page and print rules
- Set the paper once: \`@page { size: A4; margin: 18mm 16mm; }\` (or Letter) and keep it.
- On screen, show sheets: a centered column at paper width on a quiet background, so the preview looks like the PDF.
- \`@media print\`: drop shadows and backgrounds that waste ink, keep text black or near-black, show link targets where they matter.
- Breaks: \`break-before: page\` for major parts; \`break-inside: avoid\` on figures, tables, callouts and heading + first paragraph; repeat table headers (\`thead { display: table-header-group }\`).
- Measure 60–75 characters, body 10–12 pt in print, line height about 1.5; a clear type scale with few sizes.
- Footnotes as numbered notes at the section or document end, linked both ways.

## Content discipline
- Real copy, real numbers or clearly marked sample values; no lorem.
- Tables only for comparisons; prose for arguments; lists for steps.
- Images carry alt text and a caption; diagrams stay legible in black and white.
- Every citation marker in the text (\`[1]\`, \`[S3]\`, a footnote number) resolves to an entry in the references with the source's title and link; a statement no source makes is marked as your own assessment or left out.

## Anti-patterns
- Web landing-page chrome (hero buttons, sticky nav, carousels) on a document
- Fixed-height sections that clip text in print
- Light-grey body text or text over images that fails in print
- A wall of equal-weight paragraphs without headings or a summary
- Interactive controls that do nothing on paper

## Done check
Print it to PDF in your head page by page: every page starts cleanly, nothing is cut, figures sit with their text, and the first page tells the reader what the document says.`,

  document: `# Word document craft

## Job
Produce a real .docx through \`create_document\` — compact JSON, deterministic renderer. The spec is the document; do not hand-write OOXML or append text onto the .docx.

## Hierarchy
1. **Document settings** — \`title\`, \`citationStyle\`, \`header\`/\`footer\`/\`pageNumber\` at the top level, never inside a block.
2. **Typed blocks** — one \`type\` per object: heading, paragraph, pageBreak, toc, table, quote, image, code, citation, xref, bullets, numbered, figureList, bibliography, index.
3. **Footnotes** — For an exact marker position, put \`footnote: "source"\` on the relevant item in \`runs[]\`; the marker is emitted immediately after that run. \`footnote\` or \`footnotes[]\` on the **paragraph** remains a paragraph-end fallback. A following footnote-only object is stitched onto the previous paragraph. Do not put figureList/bibliography/index/table/code on that object.
4. **TOC and scholarly lists** — \`{type:"toc", toc:{depth:3, title:"Contents"}}\` creates a real, updateable Word TOC from heading styles. \`{type:"bibliography"}\`, \`{type:"figureList"}\`, and \`{type:"index"}\` create deterministic static heading/list text from the spec; they are not native Word bibliography, Table of Figures, or XE/INDEX fields. Pair bibliography with \`citation\` blocks so it is not empty.
5. **Growth** — \`mode: "append"\` adds at the end. \`mode: "patch"\` uses \`inventory[].index\` from the previous result: replace, \`delete\`, or \`insert: "before"|"after"\`.

## Layout recipes
| Need | Spec |
| --- | --- |
| Title / section | \`{type:"heading", heading:"…", level:1\\|2\\|3}\` |
| Body + inline note | \`{type:"paragraph", runs:[{text:"Claim", footnote:"source"},{text:" continues."}]}\` |
| Body + paragraph-end note | \`{type:"paragraph", paragraph:"…", footnote:"source"}\` |
| TOC | \`{type:"toc", toc:{depth:3, title:"Contents"}}\` — never a fake numbered outline |
| Table | \`{type:"table", table:{columns, rows}}\` as its own block |

## Anti-patterns
- Mixing figureList/bibliography/index/table/code onto a paragraph or footnote object (schema-fill)
- Treating append's \`delivered\` total as invented blocks — read \`mutate.applied\` vs \`mutate.total\`
- \`workspace_append\` / hand-written OOXML on .docx
- Patch by full-text search or invented block ids — use inventory index
- A second \`toc\` on append without intending two TOC fields
- Assuming bibliography, figure list, or index blocks create native Word fields; they are static generated lists.
- Requesting unsupported advanced layout such as endnotes, section-specific page setup, or multi-column sections; keep those out of the compact schema.

## Done check
The tool result inventory lists every block by index/type/preview; footnotes appear as Word footnote references, not "List of Figures" mid-body; appends add only the blocks you sent.`
};

const DOCTRINE: Record<ArtifactCraftFamily, string> = {
  ...SPEC_RENDERER_DOCTRINE,
  ...CRAFT_DOCTRINE
};

/** The families whose artifact is an HTML page the model writes itself. */
const HAND_WRITTEN_PAGES: ReadonlySet<ArtifactCraftFamily> = new Set([
  "dashboard",
  "planner",
  "tracker",
  "html_presentation",
  "interactive_page",
  "print_page"
]);

/** A family whose doctrine documents a Mokun renderer's spec. */
export function isSpecRendererCraftFamily(family: ArtifactCraftFamily): boolean {
  return family in SPEC_RENDERER_DOCTRINE;
}

export function normalizeArtifactCraftFamily(
  value: string | null | undefined
): ArtifactCraftFamily | null {
  if (!value?.trim()) return null;
  const key = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if ((ARTIFACT_CRAFT_FAMILIES as readonly string[]).includes(key)) {
    return key as ArtifactCraftFamily;
  }
  const compact = value.trim().toLowerCase();
  return FAMILY_ALIASES[compact] ?? FAMILY_ALIASES[key] ?? null;
}

/** What the session's tool surface withholds from the craft doctrine. */
export interface ArtifactCraftSurface {
  /** Chat catalog tools this session does not offer — doctrine lines naming one are dropped. */
  unofferedTools?: ReadonlySet<string>;
  /** The session was told `PAGE_DRAFTING_RULE` with its project: it is not said twice. */
  draftingRuleTold?: boolean;
}

/**
 * The family a request resolves to on this session's surface: the Word family
 * teaches `create_document`, so where that renderer is not offered (a Design
 * tab project — a disk fact, `design-project-fact.ts`) the same request gets
 * the printed HTML page doctrine instead.
 */
export function resolveCraftFamilyForSurface(
  family: ArtifactCraftFamily,
  surface: ArtifactCraftSurface
): ArtifactCraftFamily {
  return family === "document" && surface.unofferedTools?.has("create_document")
    ? "print_page"
    : family;
}

/**
 * Doctrine lines are self-contained (one bullet, row or sentence per line), so
 * a line that tells the model to call a tool this session lacks is dropped
 * whole — one filter for every family, never a per-tool rewrite.
 */
export function restrictDoctrineToOfferedTools(
  doctrine: string,
  unofferedTools: ReadonlySet<string> | undefined
): string {
  if (!unofferedTools || unofferedTools.size === 0) return doctrine;
  // Snake-case names are distinctive bare; a plain word only counts backticked.
  const forms = [...unofferedTools].map((name) =>
    name.includes("_") ? `(?<![\\w-])${escapeRegExp(name)}(?![\\w-])` : `\`${escapeRegExp(name)}\``
  );
  const mention = new RegExp(forms.join("|"), "u");
  return doctrine
    .split("\n")
    .filter((line) => !mention.test(line))
    .join("\n");
}

export function getArtifactCraftDoctrine(
  family: ArtifactCraftFamily,
  surface: ArtifactCraftSurface = {}
): string {
  return restrictDoctrineToOfferedTools(DOCTRINE[family], surface.unofferedTools);
}

export function listArtifactCraftFamilies(): Array<{ id: ArtifactCraftFamily; title: string }> {
  return ARTIFACT_CRAFT_FAMILIES.map((id) => ({ id, title: CRAFT_FAMILY_TITLES[id] }));
}

export function buildArtifactCraftToolResult(
  familyInput: unknown,
  surface: ArtifactCraftSurface = {}
): {
  success: boolean;
  family?: ArtifactCraftFamily;
  families?: Array<{ id: ArtifactCraftFamily; title: string }>;
  drafting?: string;
  craft?: string;
  error?: string;
  message: string;
} {
  const wordRenderer = !surface.unofferedTools?.has("create_document");
  const editOps = !surface.unofferedTools?.has("edit_document");
  const offered = (entries: Array<{ id: ArtifactCraftFamily; title: string }>) =>
    entries.filter(
      (entry) => (wordRenderer || entry.id !== "document") && (editOps || entry.id !== "edit_ops")
    );
  if (familyInput == null || familyInput === "" || familyInput === "list") {
    const families = offered(listArtifactCraftFamilies());
    return {
      success: true,
      families,
      message:
        "Pick a family and call get_artifact_craft again with family set. Use this doctrine when you write the page or fill a renderer spec — it is craft guidance, not an HTML template."
    };
  }
  const named = normalizeArtifactCraftFamily(asScalarString(familyInput));
  const family =
    named && (editOps || named !== "edit_ops")
      ? resolveCraftFamilyForSurface(named, surface)
      : null;
  if (!family) {
    return {
      success: false,
      families: offered(listArtifactCraftFamilies()),
      error: `Unknown craft family: ${asScalarString(familyInput)}`,
      message: `Use one of: ${offered(listArtifactCraftFamilies())
        .map((entry) => entry.id)
        .join(
          ", "
        )} (aliases: presentation, slides, analytics, itinerary, workbench, landing, print${
        wordRenderer ? ", word, docx" : ""
      }).`
    };
  }
  return {
    success: true,
    family,
    // Ahead of the craft: it governs the first write.
    ...(HAND_WRITTEN_PAGES.has(family) && !surface.draftingRuleTold
      ? { drafting: PAGE_DRAFTING_RULE }
      : {}),
    craft: getArtifactCraftDoctrine(family, surface),
    message: `Artifact craft doctrine for ${family}. Apply these principles when building the page or spec; do not paste this as page copy.`
  };
}
