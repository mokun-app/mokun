/**
 * Advanced › About: the "Open-Source Licenses" row and its dialog. The staged
 * list is megabytes long, so it is shown one native-cut page at a time with a
 * search that jumps to the page of a hit — never one huge DOM node.
 */

import { useEffect, useState, type JSX } from "react";
import { Dialog } from "../../ui/primitives/Dialog.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { SearchField } from "../../ui/primitives/TextField.js";
import { SettingsButton, SettingsRow } from "./settings-controls.js";
import {
  licensesInfo,
  licensesPage,
  searchLicenses,
  type LicenseHit,
  type LicensesInfo
} from "../../infrastructure/tauri/open-source-licenses-bridge.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

/** Pause after the last keystroke before the native search runs. */
const SEARCH_DEBOUNCE_MS = 250; // @provenance design

type Load =
  | { state: "loading" }
  | { state: "ready"; info: LicensesInfo }
  | { state: "failed"; message: string };

export function OpenSourceLicensesCard({ mode }: { mode: ThemeMode }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <SettingsPaneCard mode={mode} title={uiText("licenses.card")}>
      <SettingsRow mode={mode} title={uiText("licenses.row")} detail={uiText("licenses.detail")}>
        <SettingsButton mode={mode} onClick={() => setOpen(true)}>
          {uiText("licenses.open")}
        </SettingsButton>
        {open ? <LicensesDialog mode={mode} onClose={() => setOpen(false)} /> : null}
      </SettingsRow>
    </SettingsPaneCard>
  );
}

function LicensesDialog({ mode, onClose }: { mode: ThemeMode; onClose: () => void }): JSX.Element {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let live = true;
    licensesInfo().then(
      (info) => live && setLoad({ state: "ready", info }),
      (error: unknown) => live && setLoad({ state: "failed", message: unknownErrorMessage(error) })
    );
    return () => {
      live = false;
    };
  }, []);
  return (
    <Dialog
      mode={mode}
      title={uiText("licenses.title")}
      subtitle={uiText("licenses.detail")}
      glyph="file-text"
      width={760}
      onClose={onClose}
    >
      <LicensesBody mode={mode} load={load} />
    </Dialog>
  );
}

function LicensesBody({ mode, load }: { mode: ThemeMode; load: Load }): JSX.Element {
  const palette = paletteFor(mode);
  const note = (text: string): JSX.Element => (
    <p style={{ margin: 0, color: palette.inkMuted, ...sizeStyle("body") }}>{text}</p>
  );
  if (load.state === "loading") return note(uiText("licenses.loading"));
  if (load.state === "failed") return note(`${uiText("licenses.loadFailed")}: ${load.message}`);
  if (!load.info.available) {
    return (
      <div role="status">
        <strong style={{ color: palette.ink }}>{uiText("licenses.unavailable")}</strong>
        {note(uiText("licenses.unavailableDetail"))}
      </div>
    );
  }
  return <LicensesReader mode={mode} pages={load.info.chunks} />;
}

function LicensesReader({ mode, pages }: { mode: ThemeMode; pages: number }): JSX.Element {
  const palette = paletteFor(mode);
  const [page, setPage] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<LicenseHit[] | null>(null);

  useEffect(() => {
    let live = true;
    licensesPage(page).then(
      (next) => live && setText(next),
      (error: unknown) => live && setText(unknownErrorMessage(error))
    );
    return () => {
      live = false;
    };
  }, [page]);

  useEffect(() => {
    if (query.trim() === "") {
      setHits(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      searchLicenses(query).then(
        (found) => live && setHits(found),
        () => live && setHits([])
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);

  const hitCount = hits?.length ?? 0;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <SearchField
        mode={mode}
        size="settings"
        fluid
        onClear={() => setQuery("")}
        value={query}
        placeholder={uiText("licenses.search")}
        aria-label={uiText("licenses.search")}
        onChange={(event) => setQuery(event.target.value)}
      />
      {hits ? (
        <div role="status" style={{ color: palette.inkMuted, ...sizeStyle("caption") }}>
          {hitCount === 0
            ? uiText("licenses.noMatches")
            : uiText("licenses.matches", { count: hitCount })}
        </div>
      ) : null}
      {hits && hitCount > 0 ? (
        <ul
          style={{
            listStyle: "none",
            margin: 0,
            padding: 0,
            maxHeight: 160,
            overflowY: "auto",
            border: `1px solid ${withAlpha(palette.borderSoft, 0.82)}`,
            borderRadius: radii.row
          }}
        >
          {hits.map((hit, index) => (
            <li key={`${hit.chunk}-${index}`}>
              <button
                type="button"
                className="cx-btn-secondary"
                aria-label={uiText("licenses.hitLabel", {
                  page: hit.chunk + 1,
                  preview: hit.preview
                })}
                onClick={() => setPage(hit.chunk)}
                style={{
                  display: "block",
                  width: "100%",
                  textAlign: "start",
                  border: "none",
                  background: hit.chunk === page ? withAlpha(palette.accent, 0.12) : "transparent",
                  color: palette.ink,
                  fontFamily: fontStacks.mono,
                  ...sizeStyle("monoCaption"),
                  padding: "4px 10px",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  cursor: "default"
                }}
              >
                {hit.preview}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <pre
        tabIndex={0}
        aria-label={uiText("licenses.title")}
        data-selectable=""
        style={{
          margin: 0,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          fontFamily: fontStacks.mono,
          ...sizeStyle("monoCaption"),
          lineHeight: 1.5,
          color: palette.ink
        }}
      >
        {text ?? uiText("licenses.loading")}
      </pre>
      <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "center" }}>
        <SettingsButton mode={mode} disabled={page === 0} onClick={() => setPage(page - 1)}>
          {uiText("licenses.previous")}
        </SettingsButton>
        <span style={{ color: palette.inkMuted, ...sizeStyle("caption") }}>
          {uiText("licenses.page", { page: page + 1, total: pages })}
        </span>
        <SettingsButton mode={mode} disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
          {uiText("licenses.next")}
        </SettingsButton>
      </div>
    </div>
  );
}
