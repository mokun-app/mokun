/**
 * "Libraries in this project" under the DocSync switch (Swift `ProjectDocSyncSettings`): what Mokun found
 * in the project's manifest files and how much documentation it fetched for each. `syncDocSync` returns at
 * once while detection and fetching run in the runtime, so the row polls while busy.
 */

import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import {
  docSyncIsBusy,
  docSyncPagesFor,
  type DocSyncLibraryView,
  type DocSyncStatusView
} from "../../domain/settings-extras.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsDisclosureRow } from "../settings/SettingsMarkedRow.js";
import { SettingsNote } from "../settings/settings-controls.js";

export interface DocSyncActions {
  loadStatus: () => Promise<DocSyncStatusView | null>;
  syncNow: () => Promise<boolean>;
}

export interface DocSyncLibrariesRowProps {
  mode: ThemeMode;
  actions: DocSyncActions;
  /** The switch above: turning it on starts a sync. */
  enabled: boolean;
}

/** Swift `schedulePoll` while detection/fetching run. @provenance design */
export const DOCSYNC_BUSY_POLL_MS = 1500;

interface DocSyncState {
  status: DocSyncStatusView | null;
  failed: boolean;
  syncNow: () => Promise<void>;
}

function useDocSync(actions: DocSyncActions, enabled: boolean): DocSyncState {
  const [status, setStatus] = useState<DocSyncStatusView | null>(null);
  const [failed, setFailed] = useState(false);
  const poll = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const refreshRef = useRef<() => Promise<void>>(async () => {});

  const schedule = useCallback((): void => {
    if (poll.current) clearTimeout(poll.current);
    poll.current = setTimeout(() => void refreshRef.current(), DOCSYNC_BUSY_POLL_MS);
  }, []);
  const refresh = useCallback(async (): Promise<void> => {
    const next = await actions.loadStatus().catch(() => null);
    if (!mounted.current) return;
    setFailed(next === null);
    if (!next) return;
    setStatus(next);
    if (docSyncIsBusy(next)) schedule();
  }, [actions, schedule]);
  refreshRef.current = refresh;

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
      if (poll.current) clearTimeout(poll.current);
    };
  }, [refresh]);

  const lastEnabled = useRef(enabled);
  useEffect(() => {
    if (lastEnabled.current === enabled) return;
    lastEnabled.current = enabled;
    schedule();
  }, [enabled, schedule]);

  const syncNow = useCallback(async (): Promise<void> => {
    await actions.syncNow().catch(() => false);
    if (!mounted.current) return;
    setStatus((current) => (current ? { ...current, state: "detecting" } : current));
    schedule();
  }, [actions, schedule]);

  return { status, failed, syncNow };
}

function LibraryLine({
  mode,
  library,
  status
}: {
  mode: ThemeMode;
  library: DocSyncLibraryView;
  status: DocSyncStatusView;
}): JSX.Element {
  const palette = paletteFor(mode);
  const pages = docSyncPagesFor(library, status);
  const fetched = pages !== undefined;
  const missing = status.enabled ? uiText("docsync.notFetchedYet") : "—";
  return (
    <div
      data-testid="docsync-library"
      style={{ display: "flex", alignItems: "center", gap: 12, ...sizeStyle("body") }}
    >
      <span
        role="img"
        aria-label={uiText(fetched ? "docsync.docsFetched" : "docsync.notFetched")}
        style={{ display: "inline-flex", color: fetched ? palette.success : palette.inkMuted }}
      >
        <PhosphorGlyph id={fetched ? "check-circle" : "circle-dashed"} size={iconSizes.toolbar} />
      </span>
      <span style={{ color: palette.ink }}>{library.tech}</span>
      {library.version ? (
        <span style={{ fontVariantNumeric: "tabular-nums", color: palette.inkSecondary }}>
          {library.version}
        </span>
      ) : null}
      <span style={{ flex: 1 }} />
      <span style={{ color: palette.inkSecondary }}>
        {fetched ? uiText("docsync.docPages", { count: pages }) : missing}
      </span>
    </div>
  );
}

function Libraries({ mode, status }: { mode: ThemeMode; status: DocSyncStatusView }): JSX.Element {
  const empty = docSyncIsBusy(status)
    ? uiText("docsync.checkingManifests")
    : uiText("docsync.noLibraries");
  return (
    <>
      {status.errorMessage ? (
        <InlineError mode={mode} size="body">
          {status.errorMessage}
        </InlineError>
      ) : null}
      {status.detected.map((library) => (
        <LibraryLine
          key={`${library.tech}@${library.version}`}
          mode={mode}
          library={library}
          status={status}
        />
      ))}
      {status.detected.length === 0 ? (
        <SettingsNote mode={mode}>{empty}</SettingsNote>
      ) : status.enabled ? null : (
        <SettingsNote mode={mode}>{uiText("docsync.turnOnHint")}</SettingsNote>
      )}
    </>
  );
}

function SyncLine({
  mode,
  status,
  onSync
}: {
  mode: ThemeMode;
  status: DocSyncStatusView;
  onSync: () => void;
}): JSX.Element {
  const busy = docSyncIsBusy(status);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <Button
        mode={mode}
        size="compact"
        onClick={onSync}
        disabled={!status.enabled || busy}
        style={{ gap: 6 }}
      >
        <PhosphorGlyph id="arrow-clockwise" size={iconSizes.control} />
        {uiText("docsync.syncNow")}
      </Button>
      {busy ? (
        <span
          role="status"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            ...sizeStyle("bodySmall"),
            color: paletteFor(mode).inkSecondary
          }}
        >
          <Spinner size="mini" tone="inherit" />
          {uiText(status.state === "detecting" ? "docsync.detecting" : "docsync.fetching")}
        </span>
      ) : null}
    </div>
  );
}

export function DocSyncLibrariesRow({
  mode,
  actions,
  enabled
}: DocSyncLibrariesRowProps): JSX.Element {
  const { status, failed, syncNow } = useDocSync(actions, enabled);
  const found = status?.detected.length ?? 0;
  return (
    <SettingsDisclosureRow
      mode={mode}
      title={uiText("docsync.librariesTitle")}
      value={found > 0 ? found.toLocaleString(formatLocale) : null}
    >
      {status ? (
        <>
          <Libraries mode={mode} status={status} />
          <SyncLine mode={mode} status={status} onSync={() => void syncNow()} />
        </>
      ) : failed ? (
        <SettingsNote mode={mode}>{uiText("docsync.loadError")}</SettingsNote>
      ) : (
        <Spinner size="small" label={uiText("docsync.loading")} tone="inherit" />
      )}
    </SettingsDisclosureRow>
  );
}
