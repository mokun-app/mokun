/**
 * A Chat-tab destination page (Projects, Library) in the chat pane's place:
 * the Design start page's frame — a scrolling page, a centered column as wide
 * as the composer, a prose heading with a one-line subtitle and trailing
 * actions. An optional `aside` (a detail column) sits beside the column; the
 * page decides when the window is wide enough for it.
 */

import type { JSX, ReactNode, Ref } from "react";
import { headerMetrics, typeScale, type ThemeMode } from "../../ui/theme/tokens.js";
import { PageHeader } from "../../ui/primitives/PageHeader.js";
import { windowAxisColumnStyle } from "../../ui/primitives/window-axis.js";

/** Width of the detail column beside the page column. */
export const DESTINATION_ASIDE_WIDTH = 360;
const ASIDE_GAP = 20;
/** Horizontal page padding (each side): the shared page inset. */
export const DESTINATION_PAGE_INSET = headerMetrics.pageInset;

export interface DestinationPageProps {
  mode: ThemeMode;
  title: string;
  subtitle?: string | undefined;
  /** Trailing header controls (a primary button, a scope switch). */
  actions?: ReactNode;
  /** Detail column beside the page column (wide windows only). */
  aside?: ReactNode;
  /** Put the header across the full width and start the aside level with the first section below it. */
  asideBelowHeader?: boolean | undefined;
  /** The scrolling page element (width measurement). */
  pageRef?: Ref<HTMLDivElement> | undefined;
  /** Content that scrolls itself: the page does not scroll and gives it the column's remaining height. */
  fill?: boolean | undefined;
  children: ReactNode;
}

export function DestinationPage({
  mode,
  title,
  subtitle,
  actions,
  aside,
  asideBelowHeader = false,
  pageRef,
  fill = false,
  children
}: DestinationPageProps): JSX.Element {
  const fillColumn = fill
    ? ({ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 } as const)
    : {};
  const headerEl = (
    <PageHeader
      mode={mode}
      title={title}
      subtitle={subtitle}
      actions={actions}
      framed={false}
      level={1}
    />
  );
  return (
    <div
      ref={pageRef}
      style={{
        flex: 1,
        minHeight: 0,
        overflow: fill ? "hidden" : "auto",
        padding: `40px ${DESTINATION_PAGE_INSET}px ${fill ? 0 : 48}px`,
        ...(fill ? { display: "flex", flexDirection: "column" } : {})
      }}
    >
      <div
        style={{
          ...windowAxisColumnStyle(
            typeScale.composerMaxWidth + (aside ? DESTINATION_ASIDE_WIDTH + ASIDE_GAP : 0)
          ),
          display: "grid",
          gap: 20,
          ...fillColumn
        }}
      >
        {asideBelowHeader ? headerEl : null}
        <div
          style={{
            display: "flex",
            alignItems: fill ? "stretch" : "flex-start",
            gap: ASIDE_GAP,
            ...(fill ? { flex: 1, minHeight: 0 } : {})
          }}
        >
          <div style={{ flex: 1, minWidth: 0, display: "grid", gap: 20, ...fillColumn }}>
            {asideBelowHeader ? null : headerEl}
            {children}
          </div>
          {aside ? (
            <aside
              style={{
                width: DESTINATION_ASIDE_WIDTH,
                flexShrink: 0,
                minWidth: 0,
                position: "sticky",
                top: 0
              }}
            >
              {aside}
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  );
}
