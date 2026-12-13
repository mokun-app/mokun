/**
 * A page made before the design system changed: the runtime flags it
 * (`ArtifactPreviewPage.drift`) with the components it carries and the tokens
 * it reads that changed since. Clients mark the page "Styles changed", name the
 * parts in the tooltip and offer "Update pages", which asks the page's chat
 * for a `restyle` job (`requestDesignAction`) with the changed names. Pure.
 */

import { uiText } from "../i18n/ui-text.js";
import type { DesignPreviewUnit } from "./design-catalog.js";
import { isRecord } from "./is-record.js";

/** What changed in the design system since a page was made. */
export interface DesignPageDrift {
  components: string[];
  tokens: string[];
}

/** The page's drift as the runtime named it; nothing for a page with no changed part. */
export function readPageDrift(value: unknown): { drift?: DesignPageDrift } {
  if (!isRecord(value)) return {};
  const names = (key: string): string[] =>
    Array.isArray(value[key])
      ? value[key].filter((entry): entry is string => typeof entry === "string" && entry !== "")
      : [];
  const drift = { components: names("components"), tokens: names("tokens") };
  return drift.components.length > 0 || drift.tokens.length > 0 ? { drift } : {};
}

/** The action beside the badge: "Update pages" asks for the restyle job. */
export interface DriftUpdate {
  onClick: () => void;
  /** A run is going or an earlier version is shown: the request would wait or hit the wrong page. */
  disabled: boolean;
}

/** What a bar shows for a page with changed styles: the pill, the tooltip and, when the page can be restyled, the action. */
export interface DriftBadgeView {
  text: string;
  title: string;
  update?: DriftUpdate & { label: string };
}

/** The badge text and the tooltip that lists the changed components and tokens; `update` adds the action. */
export function driftBadge(drift: DesignPageDrift, update?: DriftUpdate | null): DriftBadgeView {
  const lines = [
    uiText("design.drift.title"),
    ...(drift.components.length > 0
      ? [uiText("design.drift.components", { names: drift.components.join(", ") })]
      : []),
    ...(drift.tokens.length > 0
      ? [uiText("design.drift.tokens", { names: drift.tokens.join(", ") })]
      : [])
  ];
  return {
    text: uiText("design.drift.badge"),
    title: lines.join("\n"),
    ...(update ? { update: { ...update, label: uiText("design.drift.update") } } : {})
  };
}

/** The drift of page `ref` of chat `sessionId` in the listing; undefined for a page that is current or not listed. */
export function pageDrift(
  units: readonly DesignPreviewUnit[],
  sessionId: string,
  ref: string
): DesignPageDrift | undefined {
  for (const unit of units) {
    if (unit.sessionId !== sessionId) continue;
    const page = unit.pages.find((entry) => entry.ref === ref);
    if (page) return page.drift;
  }
  return undefined;
}
