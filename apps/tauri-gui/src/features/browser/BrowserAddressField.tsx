/**
 * The pane's URL field: Enter navigates, Escape restores the page's address.
 * While typing, history and open-tab matches (`browserPaneSuggest`, asked
 * after a short pause) drop down; ArrowUp / ArrowDown walk them and Enter
 * opens the highlighted one.
 */

import { useEffect, useLayoutEffect, useRef, useState, type JSX, type RefObject } from "react";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { chromeFieldStyle } from "../../ui/theme/chrome-field.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  pathOfUrl,
  serverBadgeFor,
  type LaunchpadServerView
} from "../../domain/browser-launchpad.js";
import type { BrowserSuggestionView } from "./browser-pane-port.js";

/**
 * Pause after the last keystroke before suggestions are asked for.
 * @provenance design
 */
export const SUGGEST_TYPING_PAUSE_MS = 150;

/** The highlighted row after ArrowDown / ArrowUp; -1 = none (the typed text). */
export function nextSuggestionIndex(
  current: number,
  count: number,
  key: "ArrowDown" | "ArrowUp"
): number {
  if (count <= 0) return -1;
  if (key === "ArrowDown") return current + 1 >= count ? -1 : current + 1;
  return current < 0 ? count - 1 : current - 1;
}

/**
 * Gap between the server badge and the field's edge and text.
 * @provenance design
 */
const BADGE_INSET = 4;

export interface BrowserAddressFieldProps {
  mode: ThemeMode;
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  /** The page's own address, restored by Escape. */
  pageUrl: string;
  onChange: (value: string) => void;
  onEditing: (editing: boolean) => void;
  onSubmit: (url: string) => void;
  suggest: (query: string) => Promise<BrowserSuggestionView[]>;
  /** The servers of this chat: a page served by one shows its name and port before the path. */
  servers?: readonly LaunchpadServerView[];
}

function ServerBadge({
  mode,
  text,
  innerRef
}: {
  mode: ThemeMode;
  text: string;
  innerRef: RefObject<HTMLSpanElement | null>;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      ref={innerRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        insetInlineStart: BADGE_INSET,
        top: BADGE_INSET,
        bottom: BADGE_INSET,
        boxSizing: "border-box",
        padding: "0 6px",
        display: "inline-flex",
        alignItems: "center",
        borderRadius: radii.badge,
        fontFamily: fontStacks.mono,
        ...sizeStyle("badge"),
        color: palette.accent,
        background: withAlpha(palette.accent, 0.12),
        pointerEvents: "none",
        whiteSpace: "nowrap"
      }}
    >
      {text}
    </span>
  );
}

function SuggestionList({
  mode,
  suggestions,
  highlight,
  onPick
}: {
  mode: ThemeMode;
  suggestions: readonly BrowserSuggestionView[];
  highlight: number;
  onPick: (url: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <ul
      id="browser-address-suggestions"
      role="listbox"
      aria-label={uiText("browser.chrome.suggestions")}
      style={{
        position: "absolute",
        top: 32,
        left: 0,
        right: 0,
        zIndex: layers.popover,
        margin: 0,
        padding: 4,
        listStyle: "none",
        borderRadius: radii.control,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      {suggestions.map((suggestion, index) => (
        <li
          key={suggestion.url}
          id={`browser-suggestion-${index}`}
          role="option"
          aria-selected={index === highlight}
          // Mouse down, not click: the field must not blur before the pick lands.
          onMouseDown={(event) => {
            event.preventDefault();
            onPick(suggestion.url);
          }}
          style={{
            padding: "4px 8px",
            borderRadius: radii.row,
            cursor: "default",
            background: index === highlight ? withAlpha(palette.accent, 0.12) : "transparent",
            ...sizeStyle("caption"),
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {suggestion.title ? `${suggestion.title} · ${suggestion.url}` : suggestion.url}
        </li>
      ))}
    </ul>
  );
}

export function BrowserAddressField({
  mode,
  inputRef,
  value,
  pageUrl,
  onChange,
  onEditing,
  onSubmit,
  suggest,
  servers = []
}: BrowserAddressFieldProps): JSX.Element {
  const [focused, setFocused] = useState(false);
  const [suggestions, setSuggestions] = useState<BrowserSuggestionView[]>([]);
  const [highlight, setHighlight] = useState(-1);

  useEffect(() => {
    const query = value.trim();
    if (!focused || !query || query === pageUrl) {
      setSuggestions([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void suggest(query).then((found) => {
        if (!live) return;
        setSuggestions(found);
        setHighlight(-1);
      });
    }, SUGGEST_TYPING_PAUSE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [value, focused, pageUrl, suggest]);

  // The badge stands in for the origin until the user edits the address.
  const badge = !focused && value === pageUrl ? serverBadgeFor(pageUrl, servers) : null;
  const badgeRef = useRef<HTMLSpanElement | null>(null);
  const [badgeWidth, setBadgeWidth] = useState(0);
  useLayoutEffect(() => {
    setBadgeWidth(badge ? (badgeRef.current?.offsetWidth ?? 0) : 0);
  }, [badge]);
  useEffect(() => {
    if (focused) inputRef.current?.select();
  }, [focused, inputRef]);

  const open = focused && suggestions.length > 0;
  const go = (url: string): void => {
    setSuggestions([]);
    onSubmit(url);
    inputRef.current?.blur();
  };
  return (
    <div style={{ position: "relative", flex: 1, minWidth: 0, marginInlineStart: 6 }}>
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls="browser-address-suggestions"
        aria-autocomplete="list"
        aria-activedescendant={
          open && highlight >= 0 ? `browser-suggestion-${highlight}` : undefined
        }
        aria-label={uiText("browser.pane.address")}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        placeholder={uiText("browser.pane.addressPlaceholder")}
        value={badge ? pathOfUrl(value) : value}
        onFocus={() => {
          setFocused(true);
          onEditing(true);
        }}
        onBlur={() => {
          setFocused(false);
          onEditing(false);
        }}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && open) {
            event.preventDefault();
            setHighlight(nextSuggestionIndex(highlight, suggestions.length, event.key));
          } else if (event.key === "Enter") {
            const picked = open ? suggestions[highlight] : undefined;
            const target = picked?.url ?? value.trim();
            if (!target) return;
            event.preventDefault();
            go(target);
          } else if (event.key === "Escape") {
            onChange(pageUrl);
            event.currentTarget.blur();
          }
        }}
        style={{
          ...chromeFieldStyle(mode),
          width: "100%",
          paddingInlineStart: badge ? BADGE_INSET * 2 + badgeWidth : undefined,
          fontFamily: fontStacks.mono,
          ...sizeStyle("monoCaption")
        }}
      />
      {badge ? <ServerBadge mode={mode} text={badge} innerRef={badgeRef} /> : null}
      {open ? (
        <SuggestionList mode={mode} suggestions={suggestions} highlight={highlight} onPick={go} />
      ) : null}
    </div>
  );
}
