/**
 * The start page's Projects (after Claude Design): the design
 * projects as a grid of covers or a list with name, type and when it was
 * last opened; sorted by last viewed (the runtime's `lastViewedAt`, the
 * same on every client), last edited or name; a star (the project's `pinned`) keeps a design on top and can
 * filter the rest away. Covers are the runtime's renders.
 */

import type { JSX } from "react";
import type {
  DesignProjectLayout,
  DesignProjectSort
} from "../../application/design-library-prefs.js";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { designLastViewedAt, type DesignCoverView } from "../../domain/design-catalog.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { adaptiveGridColumns } from "../projects/adaptive-grid.js";
import { DesignCard } from "./DesignCard.js";
import { uiText } from "../../i18n/ui-text.js";
import { formatLocale } from "../../domain/ui-locale.js";

export type { DesignProjectLayout, DesignProjectSort };

export const DESIGN_PROJECT_SORTS: ReadonlyArray<{ value: DesignProjectSort; label: string }> = [
  { value: "viewed", label: uiText("design.projects.lastViewed") },
  { value: "edited", label: uiText("design.projects.lastEdited") },
  { value: "name", label: uiText("design.projects.name") }
];

/**
 * When a design was last opened, else last edited, in epoch milliseconds: the
 * record's `updatedAt` is epoch SECONDS (runtime `chat-project-index.ts`
 * `nowSeconds`), `lastViewedAt` milliseconds — one unit before they compare
 * (Swift `lastViewedSortKey`).
 */
export function designViewedOrEditedAt(project: ChatProjectSummary): number {
  return designLastViewedAt(project) ?? (project.updatedAt ?? 0) * 1000;
}

/** Starred first, then by the chosen order (viewed falls back to edited for never-opened designs). */
export function sortDesignProjects(
  projects: readonly ChatProjectSummary[],
  sort: DesignProjectSort
): ChatProjectSummary[] {
  const key = (project: ChatProjectSummary): number =>
    sort === "viewed" ? designViewedOrEditedAt(project) : (project.updatedAt ?? 0);
  return [...projects].sort((a, b) => {
    const star = Number(b.pinned === true) - Number(a.pinned === true);
    if (star !== 0) return star;
    if (sort === "name") return a.name.localeCompare(b.name);
    return key(b) - key(a);
  });
}

const formatWhen = (epochMs: number | undefined): string =>
  epochMs
    ? new Intl.DateTimeFormat(formatLocale, { dateStyle: "medium" }).format(new Date(epochMs))
    : "";

export function DesignProjectsView(props: {
  mode: ThemeMode;
  projects: ChatProjectSummary[];
  covers: Readonly<Record<string, DesignCoverView | null>>;
  layout: DesignProjectLayout;
  typeTitle: (project: ChatProjectSummary) => string;
  onOpen: (projectId: string) => void;
  onMenu?: ((project: ChatProjectSummary, x: number, y: number) => void) | undefined;
  onToggleStar?: ((project: ChatProjectSummary) => void) | undefined;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const [gridRef, gridWidth] = useElementWidth<HTMLDivElement>();
  const grid = adaptiveGridColumns(gridWidth ?? 0, 220, 300, 16);
  const star = (project: ChatProjectSummary): JSX.Element | null =>
    props.onToggleStar ? (
      <ToolbarButton
        mode={mode}
        label={
          project.pinned
            ? uiText("design.projects.unstar", { name: project.name })
            : uiText("design.projects.star", { name: project.name })
        }
        glyph="star"
        pressed={project.pinned === true}
        onClick={() => props.onToggleStar?.(project)}
      />
    ) : null;

  if (props.layout === "grid") {
    return (
      <div ref={gridRef}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${grid.count}, ${grid.columnWidth}px)`,
            gap: 16,
            width: grid.totalWidth,
            margin: "0 auto"
          }}
        >
          {props.projects.map((project) => (
            <div key={project.id} style={{ position: "relative", display: "grid" }}>
              <DesignCard
                mode={mode}
                project={project}
                cover={props.covers[project.id]}
                typeTitle={props.typeTitle(project)}
                onOpen={() => props.onOpen(project.id)}
                {...(props.onMenu
                  ? { onMenu: (x: number, y: number) => props.onMenu?.(project, x, y) }
                  : {})}
              />
              {props.onToggleStar ? (
                <span
                  style={{
                    position: "absolute",
                    top: 6,
                    insetInlineStart: 6,
                    borderRadius: radii.toolbarButton,
                    background: withAlpha(palette.panelBackground, 0.92)
                  }}
                >
                  {star(project)}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const cell = { ...sizeStyle("caption"), color: palette.inkMuted, whiteSpace: "nowrap" } as const;
  return (
    <div role="list" aria-label={uiText("design.common.designs")} style={{ display: "grid" }}>
      {props.projects.map((project) => {
        const cover = props.covers[project.id];
        return (
          <div
            key={project.id}
            role="listitem"
            onContextMenu={(event) => {
              if (!props.onMenu) return;
              event.preventDefault();
              props.onMenu(project, event.clientX, event.clientY);
            }}
            style={{
              display: "grid",
              gridTemplateColumns: "72px minmax(0, 1fr) 140px auto auto",
              alignItems: "center",
              gap: 12,
              padding: "8px 4px",
              borderBottom: `1px solid ${withAlpha(palette.borderSoft, 0.7)}`
            }}
          >
            <button
              type="button"
              className="cx-press"
              aria-label={uiText("design.common.openItem", { name: project.name })}
              onClick={() => props.onOpen(project.id)}
              style={{
                width: 72,
                height: 45,
                padding: 0,
                overflow: "hidden",
                borderRadius: radii.toolbarButton,
                border: `1px solid ${withAlpha(palette.borderSoft, 0.8)}`,
                background: withAlpha(palette.panelMuted, 0.6),
                color: palette.inkMuted,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center"
              }}
            >
              {cover ? (
                <img
                  src={cover.imageUrl}
                  alt=""
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    objectPosition: "top"
                  }}
                />
              ) : (
                <PhosphorGlyph id="palette" size={iconSizes.title} />
              )}
            </button>
            <button
              type="button"
              className="cx-press"
              onClick={() => props.onOpen(project.id)}
              style={{
                display: "grid",
                gap: 1,
                minWidth: 0,
                padding: 0,
                border: 0,
                background: "transparent",
                textAlign: "start",
                color: palette.ink
              }}
            >
              <span
                style={{
                  ...sizeStyle("body", "semibold"),
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis"
                }}
              >
                {project.name}
              </span>
              <span style={cell}>{props.typeTitle(project)}</span>
            </button>
            <span style={cell} title={uiText("design.projects.lastViewed")}>
              {formatWhen(designViewedOrEditedAt(project))}
            </span>
            {props.onMenu ? (
              <ToolbarButton
                mode={mode}
                label={uiText("design.common.itemActions", { name: project.name })}
                glyph="dots-three"
                onClick={(event) => {
                  const box = event.currentTarget.getBoundingClientRect();
                  props.onMenu?.(project, box.left, box.bottom + 4);
                }}
              />
            ) : (
              <span />
            )}
            {star(project) ?? <span />}
          </div>
        );
      })}
    </div>
  );
}
