/**
 * DocSync inside the shell modal (the modal header owns the title) — the
 * `DocSyncView.swift` layout: a 17 pt header row with the busy state and
 * "Sync Now", then one rounded card with a row per detected library and the
 * doc pages fetched for it. The on/off switch is the Customize › DocSync
 * toggle card above this view (one owner, no second copy).
 *
 * Status comes from `getDocSyncStatus`; "Sync Now" is `syncDocSync`, which
 * returns at once while detection + fetching run in the runtime, so the view
 * polls while busy (Swift 1.5 s). While DocSync is off it also polls slowly so
 * flipping the switch above shows up without reopening the pane.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  docSyncIsBusy,
  docSyncPagesFor,
  type DocSyncLibraryView,
  type DocSyncStatusView
} from "../../domain/settings-extras.js";
import { uiText } from "../../i18n/ui-text.js";

export interface DocSyncActions {
  loadStatus: () => Promise<DocSyncStatusView | null>;
  syncNow: () => Promise<boolean>;
}

export interface DocSyncViewProps {
  mode: ThemeMode;
  actions: DocSyncActions;
}

/** Swift `schedulePoll` while detection/fetching run. */
export const DOCSYNC_BUSY_POLL_MS = 1500;
/** Picks up the Customize › DocSync switch while the feature is off. */
export const DOCSYNC_IDLE_POLL_MS = 4000;

export function DocSyncView({ mode, actions }: DocSyncViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const [status, setStatus] = useState<DocSyncStatusView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const refresh = useCallback(async (): Promise<void> => {
    let next: DocSyncStatusView | null = null;
    try {
      next = await actions.loadStatus();
    } catch {
      next = null;
    }
    if (!mountedRef.current) return;
    if (next) {
      setStatus(next);
      setLoadError(null);
    } else {
      setLoadError(uiText("docsync.loadError"));
    }
    if (pollRef.current) clearTimeout(pollRef.current);
    const delay =
      next === null
        ? null
        : docSyncIsBusy(next)
          ? DOCSYNC_BUSY_POLL_MS
          : next.enabled
            ? null
            : DOCSYNC_IDLE_POLL_MS;
    pollRef.current = delay === null ? null : setTimeout(() => void refresh(), delay);
  }, [actions]);

  useEffect(() => {
    mountedRef.current = true;
    void refresh();
    return () => {
      mountedRef.current = false;
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [refresh]);

  const syncNow = async (): Promise<void> => {
    await actions.syncNow().catch(() => false);
    if (!mountedRef.current) return;
    setStatus((current) => (current ? { ...current, state: "detecting" } : current));
    if (pollRef.current) clearTimeout(pollRef.current);
    pollRef.current = setTimeout(() => void refresh(), DOCSYNC_BUSY_POLL_MS);
  };

  const busy = status !== null && docSyncIsBusy(status);

  const note = (text: string): JSX.Element => (
    <span style={{ ...roleStyle("body", "inherit"), color: palette.inkSecondary }}>{text}</span>
  );

  const libraryRow = (
    library: DocSyncLibraryView,
    index: number,
    current: DocSyncStatusView
  ): JSX.Element => {
    const pages = docSyncPagesFor(library, current);
    return (
      <div
        key={`${library.tech}@${library.version}`}
        data-testid="docsync-library"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          padding: "12px 14px",
          borderTop: index > 0 ? `1px solid ${withAlpha(palette.borderSoft, 0.5)}` : undefined
        }}
      >
        <span
          aria-label={
            pages !== undefined ? uiText("docsync.docsFetched") : uiText("docsync.notFetched")
          }
          style={{
            display: "inline-flex",
            color: pages !== undefined ? palette.success : palette.inkMuted
          }}
        >
          <PhosphorGlyph
            id={pages !== undefined ? "check-circle" : "circle-dashed"}
            size={iconSizes.toolbar}
          />
        </span>
        <span style={{ ...roleStyle("sectionTitle", "medium"), color: palette.ink }}>
          {library.tech}
        </span>
        {library.version ? (
          <span
            style={{
              ...sizeStyle("body"),
              fontVariantNumeric: "tabular-nums",
              color: palette.inkSecondary
            }}
          >
            {library.version}
          </span>
        ) : null}
        <span style={{ flex: 1 }} />
        <span style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
          {pages !== undefined
            ? uiText("docsync.docPages", { count: pages })
            : current.enabled
              ? uiText("docsync.notFetchedYet")
              : "—"}
        </span>
      </div>
    );
  };

  const libraries = (current: DocSyncStatusView): JSX.Element => (
    <>
      {current.errorMessage ? (
        <span
          role="alert"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("body"),
            color: palette.danger
          }}
        >
          <PhosphorGlyph id="warning" size={iconSizes.control} />
          {current.errorMessage}
        </span>
      ) : null}
      {current.detected.length === 0 ? (
        note(
          docSyncIsBusy(current)
            ? uiText("docsync.checkingManifests")
            : uiText("docsync.noLibraries")
        )
      ) : (
        <>
          <div
            style={{
              flexShrink: 0,
              borderRadius: radii.panel,
              background: palette.panelBackground,
              border: `1px solid ${withAlpha(palette.borderSoft, 0.7)}`,
              overflow: "hidden"
            }}
          >
            {current.detected.map((library, index) => libraryRow(library, index, current))}
          </div>
          {current.enabled ? null : note(uiText("docsync.turnOnHint"))}
        </>
      )}
    </>
  );

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 16,
        height: "100%",
        minHeight: 0,
        overflowY: "auto",
        /* 32 = Swift `ShellModalMetrics.contentInset`; 4 top / 28 bottom. */
        padding: "4px 32px 28px",
        boxSizing: "border-box"
      }}
    >
      {/* Header row (Swift `header`). */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        <span style={{ ...roleStyle("heading"), color: palette.ink }}>
          {uiText("docsync.librariesTitle")}
        </span>
        {busy ? (
          <span
            role="status"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              ...sizeStyle("body"),
              color: palette.inkSecondary
            }}
          >
            <Spinner size="mini" tone="inherit" />
            {status?.state === "detecting"
              ? uiText("docsync.detecting")
              : uiText("docsync.fetching")}
          </span>
        ) : null}
        <span style={{ flex: 1 }} />
        <Button
          mode={mode}
          variant="secondary"
          onClick={() => void syncNow()}
          disabled={status?.enabled !== true || busy}
          style={{ gap: 6 }}
        >
          <PhosphorGlyph id="arrow-clockwise" size={iconSizes.control} />
          {uiText("docsync.syncNow")}
        </Button>
      </div>

      {status ? (
        libraries(status)
      ) : loadError ? (
        note(loadError)
      ) : (
        <Spinner size="small" label={uiText("docsync.loading")} tone="inherit" />
      )}
    </div>
  );
}
