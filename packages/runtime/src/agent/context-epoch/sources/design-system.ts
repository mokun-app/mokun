/**
 * `mokun/design-system` — a project's `DESIGN.md` as a HISTORY source: a chat
 * project's (Design tab) or, on the code surface, a workspace's with a
 * `design-system/` folder beside it. The full file is written once into
 * history; a changed file appends the complete new version once; a removed
 * file appends a short notice. Nothing enters the system prompt, so picking
 * another design system mid-project costs no re-prefill. A system the code
 * surface holds (`codeDir` set) is told with workspace paths and without the
 * chat tools and page-asset copying the code surface does not have. The
 * component catalog is told once per kind: slides of a sample deck by the
 * medium, code components (web bundle, native recreations, with their stale
 * flag) as the page kit of every medium. All of it is a function of the
 * serialized value, which the version covers: no clock, catalog order.
 */

import { UNAVAILABLE } from "../types.js";
import { defineContextSource } from "../source.js";
import type { AmbientInputStore } from "../ambient-inputs.js";
import {
  NO_STYLESHEET_OUTPUT_TYPES,
  NOTICE_COLOR_ROLES,
  type ProjectDesignSystem
} from "../../../design/project-design-system.js";
import { list, isCode, inWorkspace, linked } from "./design-system-refs.js";
import { filesLines } from "./design-system-files.js";
import { officeTemplateLines } from "./design-system-office.js";
import { componentLines } from "./design-system-components.js";

export const MOKUN_DESIGN_SYSTEM_KEY = "mokun/design-system";

/** `present: false` is an explicit "no DESIGN.md" (unavailable keeps the last value). */
export type DesignSystemSourceValue =
  ({ present: true } & ProjectDesignSystem) | { present: false };

const USE =
  "Use only its colors, type and spacing: map them onto CSS custom properties in :root once and reference those variables.";

const USE_IN_CODE =
  "Use only its colors, type and spacing, written through this codebase's own styling layer (theme, tokens or CSS variables).";

/** It outranks every default look a tool card or skill names (Mokun palettes, a topic-specific direction). */
const PRECEDENCE =
  "It overrides any default palette, theme or visual direction a tool or skill suggests (the Mokun light/dark palettes, a topic-specific direction).";

const PRECEDENCE_IN_CODE =
  "It overrides any default palette, theme or visual direction a tool or skill suggests.";

/** Role labels of the token list (model-facing, English like every harness notice). */
const ROLE_LABELS: Readonly<Record<string, string>> = {
  bg: "page",
  surface: "surface",
  fg: "text",
  "fg-2": "secondary text",
  muted: "muted text",
  border: "border",
  accent: "accent",
  "accent-on": "text on accent",
  success: "success",
  "success-on": "text on success",
  warn: "warning",
  "warn-on": "text on warning",
  danger: "danger",
  "danger-on": "text on danger",
  focus: "focus"
};

/** What the source of the system changed since pages were written — the earlier versions those pages keep. */
function driftLines(value: ProjectDesignSystem): string[] {
  const drift = value.drift;
  if (!drift) return [];
  const parts = [
    ...(drift.components.length > 0 ? [`components ${list(drift.components)}`] : []),
    ...(drift.tokens.length > 0 ? [`tokens ${list(drift.tokens.map((name) => `--${name}`))}`] : [])
  ];
  return [
    `The system's source changed and the files above are current: ${parts.join("; ")}. A page built from them earlier keeps the earlier version (the preview marks it outdated); a page you write or edit takes the current one.`
  ];
}

function tokenLines(value: ProjectDesignSystem): string[] {
  const tokens = value.tokens;
  if (!tokens) return [];
  const { names } = tokens;
  const colors = NOTICE_COLOR_ROLES.flatMap((role) =>
    names.colors[role] ? [`${ROLE_LABELS[role]} ${names.colors[role]}`] : []
  );
  if (names.focusRing) colors.push(`focus ring ${names.focusRing}`);
  const families = (["display", "body", "mono"] as const).flatMap((role) =>
    names.fonts[role]
      ? [
          `${role} ${names.fonts[role]}${tokens.families[role] ? ` (${tokens.families[role]})` : ""}`
        ]
      : []
  );
  const lines = [
    `Tokens by role (custom properties of ${inWorkspace(value, tokens.source)}) — write var(--name), never the value; the names are listed here, so reading that file is not needed:`,
    ...(colors.length ? [`- colors: ${colors.join(" · ")}`] : []),
    names.series.length
      ? `- chart series, in order: ${list(names.series)}`
      : "- chart series: none declared — take the accent, then the system's other colors, in a fixed order",
    ...(names.others.length ? [`- other colors: ${list(names.others)}`] : []),
    ...(families.length ? [`- fonts: ${families.join(" · ")}`] : []),
    ...(names.radii.length ? [`- radii: ${list(names.radii)}`] : []),
    ...(names.spacing.length ? [`- spacing: ${list(names.spacing)}`] : []),
    ...(names.shadows.length ? [`- shadows: ${list(names.shadows)}`] : [])
  ];
  if (tokens.themeSelectors.length > 0) {
    lines.push(
      `Themes: the base values sit on :root; the stylesheet switches them under ${tokens.themeSelectors.map((selector) => `\`${selector}\``).join(" and ")} — let a page follow these (set data-theme on <html> to force one), never redefine the tokens.`
    );
  }
  return lines;
}

/** With a stylesheet the tokens already exist as CSS custom properties: link them, never retype. */
function useLine(value: ProjectDesignSystem): string {
  const sheet = value.stylesheets?.[0];
  if (NO_STYLESHEET_OUTPUT_TYPES.has(value.outputType ?? "")) {
    return "Use only its colors, type and spacing, written the way the output type's skill describes.";
  }
  if (isCode(value)) return USE_IN_CODE;
  if (!sheet || !value.filesDir) return USE;
  return `Use only its tokens: link ${linked(value, sheet)} and reference its custom properties instead of literal values.`;
}

function truncationLines(value: ProjectDesignSystem): string[] {
  if (!value.truncated) return [];
  const omitted = value.omittedSections ?? [];
  const rest = value.designPath
    ? ` Read the rest with workspace_read on ${value.designPath} before designing what those sections cover.`
    : "";
  return [
    omitted.length > 0
      ? `(The file is long; this is its beginning, cut at a section boundary. Not shown: ${list(omitted)}.${rest})`
      : `(The file is long; this is its beginning.${rest})`
  ];
}

function render(value: ProjectDesignSystem, lead: string): string {
  return [
    `[DESIGN SYSTEM] ${lead} ${useLine(value)} ${isCode(value) ? PRECEDENCE_IN_CODE : PRECEDENCE}`,
    ...truncationLines(value),
    ...filesLines(value),
    ...officeTemplateLines(value),
    ...componentLines(value),
    ...driftLines(value),
    ...tokenLines(value),
    "",
    value.content.trim()
  ].join("\n");
}

/** What the notice calls the file, and how it opens: a chat project's DESIGN.md or a workspace's design system. */
function leads(value: ProjectDesignSystem): { file: string; follows: string; changed: string } {
  if (!isCode(value)) {
    return {
      file: "DESIGN.md",
      follows: "This project's DESIGN.md follows.",
      changed: "This project's DESIGN.md changed — this version replaces the earlier one."
    };
  }
  const file = inWorkspace(value, "DESIGN.md");
  return {
    file,
    follows: `This workspace's design system (${file}) follows.`,
    changed: `This workspace's design system (${file}) changed — this version replaces the earlier one.`
  };
}

export function createDesignSystemContextSource(store: AmbientInputStore) {
  return defineContextSource<DesignSystemSourceValue>({
    key: MOKUN_DESIGN_SYSTEM_KEY,
    placement: "history",
    serialize: (value) => value,
    deserialize: (json) => json as DesignSystemSourceValue,
    equal: (a, b) => (a.present ? a.version : "") === (b.present ? b.version : ""),
    load: () => {
      const designSystem = store.get().designSystem;
      if (designSystem === undefined) return UNAVAILABLE;
      return designSystem ? { present: true, ...designSystem } : { present: false };
    },
    renderBaseline: (value) => (value.present ? render(value, leads(value).follows) : ""),
    renderUpdate: (previous, current) => {
      if (!current.present) {
        if (!previous.present) return "";
        return isCode(previous)
          ? `[DESIGN SYSTEM] This workspace no longer has a design system (${leads(previous).file}) — the earlier one no longer applies.`
          : "[DESIGN SYSTEM] This project no longer has a DESIGN.md — the earlier design system no longer applies; follow the template's own look.";
      }
      return previous.present
        ? render(current, leads(current).changed)
        : render(current, leads(current).follows);
    }
  });
}
