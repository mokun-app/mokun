/**
 * Rows of the DevTools drawer: one console message or one request, with its
 * source and "To chat". Console errors and failed requests are tinted red,
 * warnings amber. Text is selectable; the page's own events never see it.
 */

import type { JSX } from "react";
import {
  consoleSource,
  networkRowFailed,
  networkTarget,
  type ConsoleRowView,
  type NetworkRowView
} from "../../domain/browser-devtools.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Divider } from "../../ui/primitives/Divider.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

type Tone = "danger" | "warning" | "plain";

interface RowShellProps {
  mode: ThemeMode;
  tone: Tone;
  glyph: string;
  text: string;
  source: string;
  onToChat: () => void;
}

function RowShell({ mode, tone, glyph, text, source, onToChat }: RowShellProps): JSX.Element {
  const palette = paletteFor(mode);
  const ink =
    tone === "danger"
      ? palette.danger
      : tone === "warning"
        ? palette.warning
        : palette.inkSecondary;
  return (
    <>
      <div
        role="listitem"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "4px 8px",
          color: ink,
          background: tone === "plain" ? "transparent" : withAlpha(ink, 0.1),
          fontFamily: fontStacks.mono,
          ...sizeStyle("monoCaption"),
          userSelect: "text"
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.chevron} />
        <span
          title={text}
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {text}
        </span>
        <span style={{ flexShrink: 0, color: palette.inkMuted }}>{source}</span>
        <Button
          mode={mode}
          variant="ghost"
          size="mini"
          aria-label={uiText("browser.devtools.toChatAria")}
          onClick={onToChat}
        >
          {uiText("browser.devtools.toChat")}
        </Button>
      </div>
      <Divider mode={mode} />
    </>
  );
}

const LEVEL_GLYPH = { error: "x-circle", warning: "warning" } as const;

export function ConsoleRow(props: {
  mode: ThemeMode;
  row: ConsoleRowView;
  onToChat: () => void;
}): JSX.Element {
  const { row } = props;
  const tone = row.level === "error" ? "danger" : row.level === "warning" ? "warning" : "plain";
  const glyph =
    row.level === "error" || row.level === "warning" ? LEVEL_GLYPH[row.level] : "caret-right";
  return (
    <RowShell
      mode={props.mode}
      tone={tone}
      glyph={glyph}
      text={row.text}
      source={consoleSource(row)}
      onToChat={props.onToChat}
    />
  );
}

function networkOutcome(row: NetworkRowView): string {
  if (row.failed !== null) return row.failed;
  if (row.status === null) return uiText("browser.devtools.pending");
  return row.durationMs === null ? String(row.status) : `${row.status} · ${row.durationMs} ms`;
}

export function NetworkRow(props: {
  mode: ThemeMode;
  row: NetworkRowView;
  onToChat: () => void;
}): JSX.Element {
  const { row } = props;
  const failed = networkRowFailed(row);
  return (
    <RowShell
      mode={props.mode}
      tone={failed ? "danger" : "plain"}
      glyph={failed ? "x-circle" : "caret-right"}
      text={networkTarget(row)}
      source={networkOutcome(row)}
      onToChat={props.onToChat}
    />
  );
}
