/** The licence terms of the bundled voice models, in the app's language (runtime text). */

import type { JSX } from "react";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

export function SpeechTermsDialog({
  mode,
  title,
  text,
  onClose
}: {
  mode: ThemeMode;
  title: string;
  text: string;
  onClose: () => void;
}): JSX.Element {
  return (
    <Dialog mode={mode} title={title} onClose={onClose} width={480}>
      <div
        data-selectable=""
        style={{
          whiteSpace: "pre-wrap",
          ...sizeStyle("bodySmall"),
          color: paletteFor(mode).inkSecondary
        }}
      >
        {text}
      </div>
    </Dialog>
  );
}
