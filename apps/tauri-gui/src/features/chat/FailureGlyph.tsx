import type { JSX } from "react";
import type { FailureIcon } from "../../domain/failure-notice.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";

const GLYPHS: Readonly<Record<FailureIcon, string>> = {
  alert: "warning-circle",
  offline: "wifi-slash",
  unloaded: "lightning-slash"
};

export function FailureGlyph({ icon, size }: { icon: FailureIcon; size?: number }): JSX.Element {
  return <PhosphorGlyph id={GLYPHS[icon]} {...(size !== undefined ? { size } : {})} />;
}
