/**
 * The palette's one filter row: the kind tabs (with the totals of the last
 * "All" answer) on the left, the scope as a compact segmented control on the
 * right. Both are real buttons that never take focus from the field — Tab
 * cycles the scope from there.
 */

import { useLayoutEffect, useRef, useState, type JSX, type RefObject } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { SegmentedControl, type Segment } from "../../ui/primitives/SegmentedControl.js";
import { opacity, paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { type SearchHit, type SearchKind, type SearchScope } from "./search-palette-model.js";
import { scopeControlShown } from "./search-palette-inventory.js";
import { chooseScopeFit, type ScopeFit } from "./search-palette-fit.js";
import { tabCountLabel, type TabCount } from "./search-palette-totals.js";

const KIND_LABEL: Readonly<Record<SearchKind, string>> = {
  all: uiText("nav.search.kindAll"),
  chat: uiText("nav.search.kindChats"),
  project: uiText("nav.search.kindProjects"),
  artifact: uiText("nav.search.kindFiles"),
  lines: uiText("nav.search.kindInFiles")
};

const SCOPE_GLYPH: Readonly<Record<SearchScope, string>> = {
  all: "globe",
  workspace: "folder",
  archived: "archive"
};

/** Longest workspace name shown before its ellipsis (px). @provenance design */
const WORKSPACE_LABEL_MAX = 140;

function scopeLabel(scope: SearchScope, workspaceLabel: string | null): string {
  if (scope === "all") return uiText("nav.search.scopeAll");
  return scope === "workspace" ? (workspaceLabel ?? "") : uiText("nav.search.scopeArchive");
}

export interface SearchFiltersProps {
  mode: ThemeMode;
  scopes: readonly SearchScope[];
  /** The tabs on offer, "All" first; empty: no tab row. */
  kinds: readonly SearchKind[];
  scope: SearchScope;
  workspaceLabel: string | null;
  onScopeChange: (scope: SearchScope) => void;
  kind: SearchKind;
  onKindChange: (kind: SearchKind) => void;
  /** Known totals per kind; empty while unknown. */
  counts: Partial<Record<SearchHit["kind"], TabCount>>;
}

function KindTabs(
  props: SearchFiltersProps & { tabsRef: RefObject<HTMLDivElement | null> }
): JSX.Element {
  const { mode, counts } = props;
  const palette = paletteFor(mode);
  return (
    <div
      ref={props.tabsRef}
      role="tablist"
      aria-label={uiText("nav.search.kindLabel")}
      style={{ display: "flex", gap: 2, flexShrink: 0 }}
    >
      {props.kinds.map((kind) => {
        const count = kind === "all" || kind === "lines" ? undefined : counts[kind];
        const selected = kind === props.kind;
        const empty = count?.count === 0;
        return (
          <button
            key={kind}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-disabled={empty || undefined}
            disabled={empty && !selected}
            onClick={() => props.onKindChange(kind)}
            style={{
              display: "inline-flex",
              alignItems: "baseline",
              gap: 6,
              padding: "6px 10px",
              flexShrink: 0,
              whiteSpace: "nowrap",
              border: "none",
              borderRadius: radii.segment,
              background: selected ? palette.panelMuted : "transparent",
              color: selected ? palette.ink : palette.inkSecondary,
              opacity: empty ? opacity.faint : 1,
              fontFamily: "inherit",
              ...sizeStyle("bodySmall", selected ? "semibold" : "medium")
            }}
          >
            {KIND_LABEL[kind]}
            {count && count.count > 0 ? (
              <span
                style={{
                  color: palette.inkMuted,
                  fontVariantNumeric: "tabular-nums",
                  ...sizeStyle("caption")
                }}
              >
                {tabCountLabel(count)}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Gap between the tabs and the scope control (px). @provenance design */
const ROW_GAP = 12;

/** Icon-only segments carry no `title`: the label stays their name and tooltip. */
function scopeSegments(props: SearchFiltersProps, fit: ScopeFit): Segment<SearchScope>[] {
  return props.scopes.map((scope) => {
    const label = scopeLabel(scope, props.workspaceLabel);
    const shown = fit === "full" || (fit === "selected" && scope === props.scope);
    return {
      value: scope,
      label,
      glyph: SCOPE_GLYPH[scope],
      ...(shown ? { title: label } : {}),
      ...(shown && scope === "workspace" ? { truncateAt: WORKSPACE_LABEL_MAX } : {})
    };
  });
}

const PROBE_FITS: readonly ScopeFit[] = ["full", "selected", "icons"];

export function SearchFilters(props: SearchFiltersProps): JSX.Element {
  const rowRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const probeRefs = useRef<Partial<Record<ScopeFit, HTMLDivElement | null>>>({});
  const [fit, setFit] = useState<ScopeFit>("full");
  const hasTabs = props.kinds.length > 0 && props.scope !== "archived";
  const hasControl = scopeControlShown(props.scopes);
  const probeKey = `${props.scope}|${props.workspaceLabel}|${props.kind}|${JSON.stringify(props.counts)}|${props.kinds.join()}|${hasTabs}|${hasControl}`;
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const decide = (): void => {
      const width = (fit: ScopeFit): number => probeRefs.current[fit]?.offsetWidth ?? 0;
      if (row.clientWidth === 0) return;
      setFit(
        chooseScopeFit({
          available: row.clientWidth,
          tabs: tabsRef.current?.offsetWidth ?? 0,
          gap: ROW_GAP,
          full: width("full"),
          selected: width("selected"),
          icons: width("icons")
        })
      );
    };
    decide();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(decide);
    observer.observe(row);
    return () => observer.disconnect();
  }, [probeKey]);
  const control = (form: ScopeFit): JSX.Element => (
    <SegmentedControl
      mode={props.mode}
      label={uiText("nav.search.scopeLabel")}
      segments={scopeSegments(props, form)}
      value={props.scope}
      onChange={props.onScopeChange}
    />
  );
  // Nothing to pick: no row, no padding.
  if (!hasTabs && !hasControl) return <></>;
  return (
    // A press here must not move focus out of the field.
    <div onMouseDown={(event) => event.preventDefault()} style={{ padding: "0 16px 10px" }}>
      <div
        ref={rowRef}
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: ROW_GAP
        }}
      >
        {/* The archive only holds chats: no kinds to pick from. */}
        {hasTabs ? <KindTabs {...props} tabsRef={tabsRef} /> : <span />}
        {hasControl ? control(fit) : null}
        {/* Off-screen copies in each form: the widths the ladder compares. */}
        {hasControl ? (
          <div
            aria-hidden="true"
            inert
            style={{
              position: "absolute",
              visibility: "hidden",
              pointerEvents: "none",
              top: 0,
              left: 0,
              whiteSpace: "nowrap"
            }}
          >
            {PROBE_FITS.map((form) => (
              <div
                key={form}
                ref={(el) => {
                  probeRefs.current[form] = el;
                }}
                style={{ display: "block", width: "max-content" }}
              >
                {control(form)}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
