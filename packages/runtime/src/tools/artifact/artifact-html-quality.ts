import { graphemeCutIndex } from "../../utils/text-segmentation.js";
import { removeSpans, truncate } from "../../utils/text-utils.js";
import { EMOJI_ICON_RE, hasEmojiIconUsage, hasViewportMeta } from "./artifact-html-prepare.js";
import type {
  ArtifactManifest,
  ArtifactQualityCheck,
  ArtifactQualityReport,
  ArtifactQualityStatus
} from "./artifact-manifest.js";

function textFromHtmlFragment(fragment: string): string {
  const withoutScripts = removeSpans(fragment, /<script/gi, /<\/script>/gi, () => " ");
  return removeSpans(withoutScripts, /<style/gi, /<\/style>/gi, () => " ")
    .replace(/<[^<>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** A closing tag with text after its name; that text starts at a non-space and stops at the next `<`. */
const MALFORMED_CLOSING_TAG_RE = /<\/[a-z][a-z0-9-]*\s+[^\s<>][^<>]*>/i;
/** A Markdown link left as text. Neither part crosses a `[`, so the scan stays linear. */
const RAW_MARKDOWN_LINK_RE = /\[[^[\]]+\]\(https?:\/\/[^)[]+\)/i;
const DEAD_CONTROL_RE = /href=["']#["']|javascript:void\(0\)|onclick=["']\s*alert\(/i;

/**
 * Matches a warning names, so the fix starts at the element instead of a search.
 * @provenance design
 */
const WHERE_MAX_PLACES = 3;
/**
 * Characters of each matching line shown — enough to recognise the element.
 * @provenance design
 */
const WHERE_SNIPPET_CHARS = 80;

/**
 * " Found at line 12: <a href="#">…" for the first matches of `pattern` (global),
 * or "" without a match.
 */
function whereFound(content: string, pattern: RegExp): string {
  const places = [
    ...content.matchAll(
      new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`)
    )
  ]
    .slice(0, WHERE_MAX_PLACES)
    .map((match) => {
      const index = match.index ?? 0;
      const line = content.slice(0, index).split("\n").length;
      const lineStart = content.lastIndexOf("\n", index) + 1;
      const from = Math.max(lineStart, index - Math.floor(WHERE_SNIPPET_CHARS / 3));
      const snippet = truncate(content.slice(from).split("\n")[0]!.trim(), WHERE_SNIPPET_CHARS, "");
      return `line ${line}: ${snippet}`;
    });
  return places.length > 0 ? ` Found at ${places.join("; ")}.` : "";
}

export function clampArtifactReadLimit(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value ?? 12_000);
  if (!Number.isFinite(parsed)) return 12_000;
  return Math.min(24_000, Math.max(4_000, Math.floor(parsed)));
}

function firstHtmlMatches(content: string, pattern: RegExp, max = 12): string[] {
  return [...content.matchAll(pattern)]
    .map((match) => textFromHtmlFragment(match[1] ?? ""))
    .filter(Boolean)
    .slice(0, max);
}

export function compactHtmlArtifactContent(
  content: string,
  rel: string,
  manifest: ArtifactManifest | null,
  maxChars: number
): string {
  const title = textFromHtmlFragment(content.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const h1 = textFromHtmlFragment(content.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  const navLabels = [...content.matchAll(/<nav\b[\s\S]*?<\/nav>/gi)]
    .flatMap((nav) => firstHtmlMatches(nav[0], /<(?:a|button)\b[^>]*>([\s\S]*?)<\/(?:a|button)>/gi))
    .slice(0, 16);
  const sectionIds = [...content.matchAll(/<section[^>]+id=["']([^"']+)["']/gi)]
    .map((match) => match[1] ?? "")
    .filter(Boolean)
    .slice(0, 16);
  const details = firstHtmlMatches(content, /<summary[^>]*>([\s\S]*?)<\/summary>/gi, 16);
  const headings = firstHtmlMatches(content, /<h[23][^>]*>([\s\S]*?)<\/h[23]>/gi, 16);
  const qualityChecks = manifest?.quality?.checks ?? [];
  const findings = qualityChecks
    .filter((check) => check.status === "fail" || check.status === "warn")
    .map((check) => `- ${check.id} (${check.status}): ${check.message}`)
    .slice(0, 10);
  const budget = Math.max(1_000, Math.floor((maxChars - 2_000) / 2));
  const head = content.slice(0, graphemeCutIndex(content, budget));
  const tail =
    content.length > budget ? content.slice(Math.max(budget, content.length - budget)) : "";
  return [
    `# Artifact Summary: ${rel}`,
    `Size: ${Buffer.byteLength(content, "utf8")} bytes`,
    title ? `Title: ${title}` : "",
    h1 ? `H1: ${h1}` : "",
    manifest?.quality ? `QA: ${manifest.quality.score}/100 · ${manifest.quality.summary}` : "",
    findings.length ? `\n## QA Findings\n${findings.join("\n")}` : "",
    navLabels.length ? `\n## Nav Labels\n${navLabels.map((label) => `- ${label}`).join("\n")}` : "",
    sectionIds.length ? `\n## Section IDs\n${sectionIds.map((id) => `- ${id}`).join("\n")}` : "",
    details.length
      ? `\n## Accordion Summaries\n${details.map((item) => `- ${item}`).join("\n")}`
      : "",
    headings.length ? `\n## Headings\n${headings.map((item) => `- ${item}`).join("\n")}` : "",
    "\n## Excerpt: Head",
    head,
    tail ? "\n## Excerpt: Tail" : "",
    tail,
    '\nFull HTML omitted in auto mode. Call artifact action=read with mode:"full" only when you need exact old_string spans for artifact action=patch.'
  ]
    .filter(Boolean)
    .join("\n");
}

type PageCheck = [id: string, label: string, status: ArtifactQualityStatus, message: string];

/**
 * Cells in the widest table row from which a table can outgrow a phone screen.
 * @provenance prior
 */
const WIDE_TABLE_MIN_CELLS = 6;
const TABLE_RE = /<table\b[\s\S]*?<\/table>/gi;
const ROW_RE = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
/** Elements a visitor operates, or that carry non-text content needing a text alternative. */
const LABELLABLE_RE =
  /<(?:input|textarea|select|button|img|video|audio|canvas|iframe)\b|<a\b[^>]*\bhref|contenteditable/i;
const WIDE_CONTENT_RE =
  /<pre\b|<canvas\b|<iframe\b|\b(?:min-)?width\s*:\s*\d{3,}px|display\s*:\s*(?:inline-)?grid|grid-template-columns/i;

/** Repeated data rows per table; a header row shared by two tables is not a repeat. */
function duplicateTableRows(content: string): { repeated: number; total: number } {
  let repeated = 0;
  let total = 0;
  for (const table of content.matchAll(TABLE_RE)) {
    const rows = [...table[0].matchAll(ROW_RE)]
      .filter((row) => /<td\b/i.test(row[1] ?? ""))
      .map((row) => textFromHtmlFragment(row[1] ?? ""))
      .filter(Boolean);
    repeated += rows.length - new Set(rows).size;
    total += rows.length;
  }
  return { repeated, total };
}

function duplicateRowsCheck(content: string): PageCheck {
  const { repeated, total } = duplicateTableRows(content);
  return [
    "duplicate-rows",
    "Unique table rows",
    repeated === 0 ? "pass" : "warn",
    repeated === 0
      ? "No duplicate table rows detected."
      : `${repeated} of ${total} table rows repeat another row in the same table. Deduplicate the data — inflated counts misrepresent it.`
  ];
}

/** Placeholders that look the same in every language: an element holding only `~` or `N/A`, or lorem ipsum. */
function realisticDataCheck(content: string): PageCheck {
  return [
    "realistic-data",
    "Realistic data",
    /(>\s*(?:~|N\/A)\s*<|lorem ipsum)/i.test(content) ? "warn" : "pass",
    "Replace placeholder values (~, N/A, lorem ipsum) with realistic, subject-specific data — or drop the element."
  ];
}

function hasWideTable(content: string): boolean {
  return [...content.matchAll(ROW_RE)].some(
    (row) => (row[1]?.match(/<t[dh]\b/gi) ?? []).length >= WIDE_TABLE_MIN_CELLS
  );
}

function accessibilityCheck(content: string): PageCheck {
  const applies = LABELLABLE_RE.test(content);
  return [
    "accessibility",
    "Accessibility",
    !applies || /aria-|<label|:focus-visible|alt=/i.test(content) ? "pass" : "warn",
    applies
      ? "Include labels, focus states, alt text, or ARIA where appropriate."
      : "No controls, images or media that need an accessible name."
  ];
}

function overflowGuardCheck(content: string): PageCheck {
  const applies = WIDE_CONTENT_RE.test(content) || hasWideTable(content);
  return [
    "horizontal-overflow",
    "Overflow guard",
    !applies || /overflow-x\s*:\s*(hidden|auto)|max-width\s*:\s*100%|minmax\(\s*0/i.test(content)
      ? "pass"
      : "warn",
    applies
      ? "Guard mobile layouts against horizontal overflow."
      : "No wide content (wide tables, pre, fixed widths, grids) to guard."
  ];
}

/** The page as a document: shell, look and the honesty of its data. */
function documentChecks(content: string): PageCheck[] {
  return [
    [
      "doctype",
      "Document shell",
      /<!doctype\s+html/i.test(content) ? "pass" : "warn",
      "Include an HTML5 doctype."
    ],
    [
      "viewport",
      "Mobile viewport",
      hasViewportMeta(content) ? "pass" : "fail",
      "Add a viewport meta tag for mobile rendering."
    ],
    [
      "icons",
      "Icon system",
      hasEmojiIconUsage(content) ? "warn" : "pass",
      `Use Phosphor Icons or inline SVG/text labels instead of emoji icons.${whereFound(content, EMOJI_ICON_RE)}`
    ],
    [
      "accent-strips",
      "No accent strips",
      /border-left\s*:\s*[2-9]px\s+solid/i.test(content) ? "warn" : "pass",
      "Remove left accent color strips from cards (AI-slop trope). Use a --panel to --raised background shift with a --border hairline instead."
    ],
    realisticDataCheck(content),
    duplicateRowsCheck(content)
  ];
}

/** Only a page the user types or picks into has state to keep. */
function inputStateChecks(content: string, stateKey: string): PageCheck[] {
  if (!/<(?:input|textarea|select)\b|contenteditable/i.test(content)) return [];
  const lower = content.toLowerCase();
  return [
    [
      "persistence",
      "Local persistence",
      lower.includes("localstorage") || lower.includes("indexeddb") ? "pass" : "warn",
      "The page takes input: keep what the user enters in localStorage."
    ],
    [
      "state-key",
      "State key",
      content.includes(stateKey) ? "pass" : "info",
      `Preferred state key: ${stateKey}`
    ]
  ];
}

/** How the page behaves on other screens and for other readers. */
function presentationChecks(content: string): PageCheck[] {
  return [
    [
      "responsive-css",
      "Responsive layout",
      /@media\s*\(|clamp\(|minmax\(|auto-fit|auto-fill/i.test(content) ? "pass" : "warn",
      "Use responsive CSS for narrow screens and avoid horizontal overflow."
    ],
    accessibilityCheck(content),
    [
      "reduced-motion",
      "Motion safety",
      /prefers-reduced-motion/i.test(content) ? "pass" : "info",
      "Respect prefers-reduced-motion when animations are present."
    ]
  ];
}

/** Faults in the markup itself: ids, tags, overflow, controls and links. */
function markupChecks(content: string): PageCheck[] {
  // `(?<![\w-])`: `data-section-id="x"` is not an id attribute.
  const ids = [...content.matchAll(/(?<![\w-])id=["']([^"']+)["']/gi)].map((match) => match[1]);
  const duplicateIds = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  return [
    [
      "duplicate-ids",
      "Unique element IDs",
      duplicateIds.length === 0 ? "pass" : "warn",
      duplicateIds.length === 0
        ? "No duplicate id attributes found."
        : `Duplicate id attributes: ${duplicateIds.slice(0, 6).join(", ")}`
    ],
    [
      "malformed-tags",
      "Malformed closing tags",
      MALFORMED_CLOSING_TAG_RE.test(content) ? "warn" : "pass",
      `Closing tags should not contain attributes; fix malformed tags with artifact action=patch.${whereFound(content, MALFORMED_CLOSING_TAG_RE)}`
    ],
    overflowGuardCheck(content),
    [
      "dead-controls",
      "No dead controls",
      DEAD_CONTROL_RE.test(content) ? "warn" : "pass",
      `Remove or wire placeholder links/buttons: each must reach a real section ID or run working JavaScript (a link back to the top may stay).${whereFound(content, DEAD_CONTROL_RE)}`
    ],
    [
      "markdown-link-rendering",
      "Markdown links rendered",
      RAW_MARKDOWN_LINK_RE.test(content) ? "warn" : "pass",
      RAW_MARKDOWN_LINK_RE.test(content)
        ? "Markdown links are visible as raw text. Convert them into real anchor actions."
        : "No raw Markdown links are visible in the artifact."
    ]
  ];
}

function scoredReport(checks: ArtifactQualityCheck[]): ArtifactQualityReport {
  const passWeight = checks.reduce((sum, check) => {
    if (check.status === "pass") return sum + 1;
    if (check.status === "info") return sum + 0.75;
    if (check.status === "warn") return sum + 0.35;
    return sum;
  }, 0);
  const baseScore = Math.round((passWeight / checks.length) * 100);
  const failedIds = new Set(
    checks.filter((check) => check.status === "fail").map((check) => check.id)
  );
  const score = failedIds.size > 0 ? Math.min(baseScore, 84) : baseScore;
  const warnings = checks.filter(
    (check) => check.status === "warn" || check.status === "fail"
  ).length;
  return {
    kind: "html-static",
    generatedAt: new Date().toISOString(),
    score,
    summary:
      warnings === 0
        ? "Static artifact QA passed."
        : `${warnings} static QA item${warnings === 1 ? "" : "s"} need attention.`,
    checks,
    screenshot: {
      status: "pending",
      message:
        "Preview rendering is available in the inspector; static QA is recorded here for automation and review."
    }
  };
}

export function htmlQualityReport(content: string, stateKey: string): ArtifactQualityReport {
  const checks: ArtifactQualityCheck[] = [
    ...documentChecks(content),
    ...inputStateChecks(content, stateKey),
    ...presentationChecks(content),
    ...markupChecks(content)
  ].map(([id, label, status, message]) => ({ id, label, status, message }));
  return scoredReport(checks);
}

export function hasActionableArtifactQualityFindings(
  report: ArtifactQualityReport | undefined
): boolean {
  return (
    report?.checks.some((check) => check.status === "fail" || check.status === "warn") ?? false
  );
}
