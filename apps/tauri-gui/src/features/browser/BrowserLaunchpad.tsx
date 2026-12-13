/**
 * The pane's start page, shown instead of an empty page: a centered column
 * with a hero (the address prompt), the servers this chat's tasks listen with
 * ("Open"), the project's scripts ("Start" as a background task), a grid of
 * the project's recent pages and the pane's own shortcuts. A section without
 * rows is left out; with nothing to offer the hero stands alone.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import {
  launchpadIsEmpty,
  type BrowserLaunchpadView,
  type LaunchpadScriptView
} from "../../domain/browser-launchpad.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Eyebrow } from "../../ui/primitives/Eyebrow.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { Keycap } from "../../ui/primitives/Keycap.js";
import {
  iconSizes,
  opacity,
  paletteFor,
  radii,
  roleStyle,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { frameStyle, RecentTile, ScriptRow, ServerCard } from "./BrowserLaunchpadRows.js";

export interface BrowserLaunchpadProps {
  mode: ThemeMode;
  /** The last answer; null while it is unknown. */
  launchpad: BrowserLaunchpadView | null;
  starting: ReadonlySet<string>;
  error: string | null;
  platform: DesktopPlatform;
  onOpen: (url: string) => void;
  onStart: (script: LaunchpadScriptView) => void;
  /** Puts the cursor into the header's address field. */
  onFocusAddress: () => void;
  /** The moment "since" is counted against. */
  now?: number;
}

/**
 * Edge of the hero tile.
 * @provenance design
 */
const HERO_TILE = 48;

/**
 * Widest the column grows.
 * @provenance design
 */
const COLUMN_WIDTH = 560;

/**
 * Share of the pane's height above the hero.
 * @provenance design
 */
const TOP_SHARE = "10%";

function Section({
  mode,
  glyph,
  title,
  children
}: {
  mode: ThemeMode;
  glyph: string;
  title: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          color: paletteFor(mode).inkMuted
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.caption} />
        <Eyebrow mode={mode} as="h3">
          {title}
        </Eyebrow>
      </div>
      {children}
    </section>
  );
}

function Hero({
  mode,
  chord,
  onFocusAddress
}: {
  mode: ThemeMode;
  chord: string;
  onFocusAddress: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <header
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 10,
        textAlign: "center"
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: HERO_TILE,
          height: HERO_TILE,
          borderRadius: radii.card,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: palette.accent,
          background: withAlpha(palette.accent, opacity.tintStrong)
        }}
      >
        <PhosphorGlyph id="globe" size={iconSizes.prominent} />
      </span>
      <h2 style={{ margin: 0, color: palette.ink, ...roleStyle("headline") }}>
        {uiText("browser.launchpad.title")}
      </h2>
      <p
        style={{ margin: 0, maxWidth: 420, color: palette.inkSecondary, ...roleStyle("bodySmall") }}
      >
        {uiText("browser.launchpad.subtitle")}
      </p>
      <Button
        mode={mode}
        variant="secondary"
        size="hero"
        onClick={onFocusAddress}
        style={{
          width: "100%",
          maxWidth: 440,
          marginTop: 6,
          justifyContent: "flex-start",
          gap: 10,
          borderRadius: radii.pill,
          color: palette.inkMuted
        }}
      >
        <PhosphorGlyph id="magnifying-glass" size={iconSizes.control} />
        <span style={{ flex: 1, textAlign: "start", fontWeight: "normal" }}>
          {uiText("browser.launchpad.addressPrompt")}
        </span>
        <Keycap mode={mode}>{chord}</Keycap>
      </Button>
    </header>
  );
}

function Shortcuts({ mode, mod }: { mode: ThemeMode; mod: string }): JSX.Element {
  const hints: Array<[string, string]> = [
    [`${mod}L`, uiText("browser.pane.address")],
    [`${mod}R`, uiAction("page.reload").label],
    [`${mod}F`, uiText("browser.chrome.findInPage")]
  ];
  return (
    <footer
      style={{
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        gap: "6px 16px",
        ...sizeStyle("caption"),
        color: paletteFor(mode).inkMuted
      }}
    >
      {hints.map(([keys, label]) => (
        <span key={keys} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Keycap mode={mode}>{keys}</Keycap>
          {label}
        </span>
      ))}
    </footer>
  );
}

const LIST: CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: "none",
  display: "flex",
  flexDirection: "column"
};

export function BrowserLaunchpad({
  mode,
  launchpad,
  starting,
  error,
  platform,
  onOpen,
  onStart,
  onFocusAddress,
  now = Date.now()
}: BrowserLaunchpadProps): JSX.Element {
  const mod = platform === "macos" ? "⌘" : "Ctrl+";
  const view = launchpad && !launchpadIsEmpty(launchpad) ? launchpad : null;
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        boxSizing: "border-box"
      }}
    >
      <div style={{ flex: `0 0 ${TOP_SHARE}`, minHeight: 24 }} />
      <div
        style={{
          width: "100%",
          maxWidth: COLUMN_WIDTH,
          boxSizing: "border-box",
          display: "flex",
          flexDirection: "column",
          gap: 24,
          padding: "0 24px 32px"
        }}
      >
        <Hero mode={mode} chord={`${mod}L`} onFocusAddress={onFocusAddress} />
        {view && view.servers.length > 0 ? (
          <Section mode={mode} glyph="pulse" title={uiText("browser.launchpad.running")}>
            <ul style={{ ...LIST, gap: 8 }}>
              {view.servers.map((server) => (
                <ServerCard
                  key={server.taskId + server.port}
                  mode={mode}
                  server={server}
                  now={now}
                  onOpen={onOpen}
                />
              ))}
            </ul>
          </Section>
        ) : null}
        {view && view.scripts.length > 0 ? (
          <Section mode={mode} glyph="play" title={uiText("browser.launchpad.scripts")}>
            <ul style={{ ...LIST, ...frameStyle(mode), overflow: "hidden" }}>
              {view.scripts.map((script, index) => (
                <ScriptRow
                  key={script.name}
                  mode={mode}
                  script={script}
                  busy={starting.has(script.name)}
                  first={index === 0}
                  onStart={onStart}
                />
              ))}
            </ul>
            {error ? <InlineError mode={mode}>{error}</InlineError> : null}
          </Section>
        ) : null}
        {view && view.recent.length > 0 ? (
          <Section
            mode={mode}
            glyph="clock-counter-clockwise"
            title={uiText("browser.launchpad.recent")}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
                gap: 8
              }}
            >
              {view.recent.slice(0, 8).map((page) => (
                <RecentTile key={page.url} mode={mode} page={page} onOpen={onOpen} />
              ))}
            </div>
          </Section>
        ) : null}
        <Shortcuts mode={mode} mod={mod} />
      </div>
    </div>
  );
}
