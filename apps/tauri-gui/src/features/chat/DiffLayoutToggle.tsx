/** Before / After columns or one list: the diff's layout choice, kept per browser, and its button. */

import { useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";

const PREFERENCE_KEY = "mokun.chat.diffSideBySide";

function readPreference(): boolean {
  try {
    return localStorage.getItem(PREFERENCE_KEY) !== "0";
  } catch {
    return true;
  }
}

function writePreference(sideBySide: boolean): void {
  try {
    localStorage.setItem(PREFERENCE_KEY, sideBySide ? "1" : "0");
  } catch {
    // The choice then lasts for this view only.
  }
}

export function usePreferSideBySide(): [boolean, (sideBySide: boolean) => void] {
  const [prefers, setPrefers] = useState(readPreference);
  const choose = (sideBySide: boolean): void => {
    writePreference(sideBySide);
    setPrefers(sideBySide);
  };
  return [prefers, choose];
}

function LayoutGlyph({ sideBySide }: { sideBySide: boolean }): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="none">
      {sideBySide ? (
        <>
          <rect
            x="1.5"
            y="2.5"
            width="11"
            height="9"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.3"
          />
          <path d="M7 2.8v8.4" stroke="currentColor" strokeWidth="1.3" />
        </>
      ) : (
        <path
          d="M2 3.5h10M2 7h10M2 10.5h10"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}

export function DiffLayoutToggle({
  mode,
  sideBySide,
  onChange
}: {
  mode: ThemeMode;
  sideBySide: boolean;
  onChange: (sideBySide: boolean) => void;
}): JSX.Element {
  const label = uiText(sideBySide ? "chat.tool.inlineDiff" : "chat.tool.sideBySideDiff");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={() => onChange(!sideBySide)}
      style={{ alignSelf: "flex-end", display: "inline-flex", color: paletteFor(mode).inkMuted }}
    >
      <LayoutGlyph sideBySide={sideBySide} />
    </button>
  );
}
