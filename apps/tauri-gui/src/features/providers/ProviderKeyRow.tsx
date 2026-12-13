/**
 * The API-key row of the Connection group. A stored key is never read back:
 * the row says where it lives ("Saved in Windows Credential Manager") with
 * "Replace…"; without one it is an empty secure field and "Get API key ↗".
 * A pasted key is saved on Return or when focus leaves, then checked at once.
 */

import type { JSX } from "react";
import { useState } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { safeExternalHref } from "../../ui/markdown/safe-link-policy.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface ProviderKeyRowProps {
  mode: ThemeMode;
  /** Visible label, also the field's name ("API key" / "API key (optional)"). */
  label: string;
  /** The desktop app's credential store exists; false = an honest notice. */
  available: boolean;
  /** A key for this provider is in the credential store. */
  saved: boolean;
  /** Where the store lives, in words ("Windows Credential Manager"). */
  storeName: string;
  /** The provider turned the stored key down. */
  rejected: boolean;
  /** What the provider answered, shown under a rejected key. */
  rejectedDetail: string | null;
  /** A key page to open ("Get API key"), when the provider has one. */
  keyPageUrl: string | undefined;
  /** First-time hint under the empty field. */
  showHint: boolean;
  busy: boolean;
  error: string | null;
  onSave: (key: string) => void;
}

export function ProviderKeyRow({
  mode,
  label,
  available,
  saved,
  storeName,
  rejected,
  rejectedDetail,
  keyPageUrl,
  showHint,
  busy,
  error,
  onSave
}: ProviderKeyRowProps): JSX.Element {
  const palette = paletteFor(mode);
  const [replacing, setReplacing] = useState(false);
  const [draft, setDraft] = useState("");
  const editing = !saved || replacing;
  const commit = (): void => {
    const key = draft.trim();
    if (key.length === 0) return;
    setDraft("");
    setReplacing(false);
    onSave(key);
  };
  const cancel = (): void => {
    setDraft("");
    setReplacing(false);
  };

  if (!available) {
    return (
      <span style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>
        {uiText("providers.settings.desktopOnly")}
      </span>
    );
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        {editing ? (
          <>
            <TextField
              mode={mode}
              mono
              type="password"
              autoComplete="off"
              spellCheck={false}
              autoFocus={replacing}
              disabled={busy}
              aria-label={label}
              placeholder={uiText("providerPane.key.placeholder")}
              value={draft}
              style={{ flex: 1 }}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commit();
                } else if (event.key === "Escape" && saved) {
                  event.stopPropagation();
                  cancel();
                }
              }}
            />
            {keyPageUrl && safeExternalHref(keyPageUrl) ? (
              <a
                href={keyPageUrl}
                target="_blank"
                rel="noreferrer noopener"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  flexShrink: 0,
                  ...sizeStyle("body"),
                  color: palette.accent
                }}
              >
                {uiText("providers.settings.getKey")}
                <PhosphorGlyph id="arrow-square-out" size={iconSizes.inline} />
              </a>
            ) : null}
          </>
        ) : (
          <>
            <span
              style={{ display: "inline-flex", color: rejected ? palette.danger : palette.success }}
            >
              <PhosphorGlyph id={rejected ? "lock-open" : "lock"} size={iconSizes.inline} />
            </span>
            <span
              style={{
                flex: 1,
                minWidth: 0,
                ...sizeStyle("body"),
                color: rejected ? palette.danger : palette.ink
              }}
            >
              {rejected
                ? uiText("providerPane.key.rejected")
                : uiText("providerPane.key.savedIn", { store: storeName })}
            </span>
            <Button
              mode={mode}
              size="compact"
              variant={rejected ? "primary" : "secondary"}
              disabled={busy}
              onClick={() => setReplacing(true)}
            >
              {uiText(rejected ? "providerPane.key.replaceKey" : "providerPane.key.replace")}
            </Button>
          </>
        )}
      </div>
      {rejected && rejectedDetail && !editing ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
          {rejectedDetail}
        </span>
      ) : null}
      {editing && showHint ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkSecondary }}>
          {uiText("providerPane.key.hint", { store: storeName })}
        </span>
      ) : null}
      {error ? (
        <InlineError mode={mode} size="body">
          {error}
        </InlineError>
      ) : null}
    </div>
  );
}
