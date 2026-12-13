/**
 * The rows of the start page: a running server (card), a project script (a row
 * of one bordered list) and a recent page (a grid tile). Each carries its
 * page's icon (`PageIcon`).
 */

import type { CSSProperties, JSX } from "react";
import {
  displayAddress,
  hostOfUrl,
  sinceText,
  type LaunchpadScriptView,
  type LaunchpadServerView,
  type RecentPageView
} from "../../domain/browser-launchpad.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { Button } from "../../ui/primitives/Button.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { PageIcon } from "./PageIcon.js";

/**
 * Edge of the icon tile of a server card.
 * @provenance design
 */
const SERVER_TILE = 34;
/**
 * Edge of the icon tile of a recent page.
 * @provenance design
 */
const PAGE_TILE = 40;

const ELLIPSIS: CSSProperties = {
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

const COLUMN: CSSProperties = { flex: 1, minWidth: 0, display: "flex", flexDirection: "column" };

/** The hairline frame of a card or a list. */
export function frameStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    borderRadius: radii.control,
    border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
    background: palette.panelBackground
  };
}

export function ServerCard({
  mode,
  server,
  now,
  onOpen
}: {
  mode: ThemeMode;
  server: LaunchpadServerView;
  now: number;
  onOpen: (url: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const name = server.scriptName ?? server.command;
  const address = displayAddress(server.url);
  return (
    <li
      style={{
        ...frameStyle(mode),
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "10px 12px"
      }}
    >
      <PageIcon
        mode={mode}
        size={SERVER_TILE}
        favicon={server.favicon}
        host={hostOfUrl(server.url)}
        glyph="terminal"
      />
      <span style={{ ...COLUMN, gap: 2 }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: 8, minWidth: 0 }}>
          <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.ink, ...ELLIPSIS }}>
            {name}
          </span>
          {server.scriptName ? (
            <span
              style={{
                fontFamily: fontStacks.mono,
                ...sizeStyle("monoCaption"),
                color: palette.inkMuted,
                ...ELLIPSIS
              }}
            >
              {server.command}
            </span>
          ) : null}
        </span>
        <span
          style={{
            fontFamily: fontStacks.mono,
            ...sizeStyle("monoCaption"),
            color: palette.inkSecondary,
            ...ELLIPSIS
          }}
        >
          {address}
          {server.startedAt > 0 ? (
            <span style={{ fontFamily: fontStacks.chrome, color: palette.inkMuted }}>
              {` · ${sinceText(server.startedAt, now)}`}
            </span>
          ) : null}
        </span>
      </span>
      <Button
        mode={mode}
        size="compact"
        variant="primary"
        aria-label={uiText("browser.launchpad.openAria", { name: address })}
        onClick={() => onOpen(server.url)}
      >
        {uiText("browser.launchpad.open")}
      </Button>
    </li>
  );
}

export function ScriptRow({
  mode,
  script,
  busy,
  first,
  onStart
}: {
  mode: ThemeMode;
  script: LaunchpadScriptView;
  busy: boolean;
  first: boolean;
  onStart: (script: LaunchpadScriptView) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const running = script.taskId !== undefined;
  const label = busy
    ? uiText("browser.launchpad.starting", { name: script.name })
    : uiText("browser.launchpad.startAria", { name: script.name });
  return (
    <li
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 44,
        padding: "6px 8px 6px 14px",
        borderTop: first ? "none" : `1px solid ${withAlpha(palette.borderSoft, 0.7)}`
      }}
    >
      <span
        style={{
          ...sizeStyle("bodySmall", "semibold"),
          color: palette.ink,
          flex: "0 0 auto",
          maxWidth: "36%",
          ...ELLIPSIS
        }}
      >
        {script.name}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          fontFamily: fontStacks.mono,
          ...sizeStyle("monoCaption"),
          color: palette.inkMuted,
          ...ELLIPSIS
        }}
      >
        {script.script}
      </span>
      {script.port !== undefined ? (
        <span
          style={{
            fontFamily: fontStacks.mono,
            ...sizeStyle("monoCaption"),
            color: palette.inkSecondary
          }}
        >
          :{script.port}
        </span>
      ) : null}
      {running ? (
        <Badge mode={mode} tone="success">
          {uiText("browser.launchpad.runningBadge")}
        </Badge>
      ) : (
        <Button
          mode={mode}
          size="compact"
          variant="ghost"
          iconOnly
          aria-label={label}
          title={label}
          disabled={busy}
          onClick={() => onStart(script)}
        >
          {busy ? <Spinner size="mini" /> : <PhosphorGlyph id="play" size={iconSizes.inline} />}
        </Button>
      )}
    </li>
  );
}

export function RecentTile({
  mode,
  page,
  onOpen
}: {
  mode: ThemeMode;
  page: RecentPageView;
  onOpen: (url: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const host = hostOfUrl(page.url);
  const address = displayAddress(page.url);
  return (
    <button
      type="button"
      className="cx-launch-tile"
      title={page.title ? `${page.title} · ${page.url}` : page.url}
      aria-label={page.title ? `${page.title} · ${address}` : address}
      onClick={() => onOpen(page.url)}
      style={{
        ...frameStyle(mode),
        display: "flex",
        alignItems: "center",
        gap: 10,
        minWidth: 0,
        padding: 10,
        textAlign: "start",
        font: "inherit",
        color: "inherit"
      }}
    >
      <PageIcon
        mode={mode}
        size={PAGE_TILE}
        favicon={page.favicon}
        host={host}
        title={page.title}
      />
      <span style={{ ...COLUMN, gap: 2 }}>
        <span style={{ ...sizeStyle("bodySmall", "semibold"), color: palette.ink, ...ELLIPSIS }}>
          {page.title || host}
        </span>
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted, ...ELLIPSIS }}>
          {host}
        </span>
      </span>
    </button>
  );
}
