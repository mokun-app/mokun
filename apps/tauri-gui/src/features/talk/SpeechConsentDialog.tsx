/**
 * The one-time consent before the first read-aloud or talk session: the voice is synthetic and
 * its models come with terms of use. The runtime owns the terms' title, text and version. Open
 * exactly while `useSpeechConsent().request` holds a request. Swift `SpeechConsentSheet`.
 */

import type { JSX } from "react";
import { useState } from "react";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { paletteFor, radii, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { useSpeechConsent } from "../../application/speech/use-talk-mode.js";
import { uiText } from "../../i18n/ui-text.js";

export function SpeechConsentDialog({ mode }: { mode: ThemeMode }): JSX.Element | null {
  const consent = useSpeechConsent();
  const { request } = consent;
  const [showTerms, setShowTerms] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const palette = paletteFor(mode);
  if (request === null) return null;
  const { terms } = request;
  const close = (): void => {
    setShowTerms(false);
    consent.decline();
  };
  return (
    <Dialog
      mode={mode}
      title={terms.title || uiText("talk.dock.synthetic")}
      glyph="waveform"
      onClose={close}
      dismissible={!accepting}
      width={440}
      footer={
        <>
          <Button mode={mode} variant="secondary" disabled={accepting} onClick={close}>
            {uiText("app.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={accepting}
            onClick={() => {
              setAccepting(true);
              void consent.accept().finally(() => {
                setAccepting(false);
                setShowTerms(false);
              });
            }}
          >
            {uiText("talk.consent.understood")}
          </Button>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <p style={{ margin: 0, ...sizeStyle("body"), color: palette.ink }}>
          {uiText("talk.consent.lead")}
        </p>
        {showTerms ? (
          <div
            data-selectable=""
            style={{
              maxHeight: 220,
              overflowY: "auto",
              padding: 12,
              borderRadius: radii.control,
              whiteSpace: "pre-wrap",
              background: palette.panelMuted,
              ...sizeStyle("bodySmall"),
              color: palette.inkSecondary
            }}
          >
            {terms.text}
          </div>
        ) : (
          <div>
            <Button mode={mode} variant="secondary" onClick={() => setShowTerms(true)}>
              {uiText("talk.consent.readTerms")}
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
