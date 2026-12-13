/**
 * Mermaid theme variables from the app palette — the one role mapping shared
 * with the Mac and iPhone clients. Nodes are a raised surface on the block
 * background, edges are muted ink (never accent, never the faint border), and
 * the accent only tints notes. Every value is opaque hex: Mermaid's colour
 * math does not accept `rgba()`.
 */

import { DIAGRAM_FONT_PX } from "./diagram-layout.js";
import { blendOver, fontStacks, paletteFor, type ThemeMode } from "../../../ui/theme/tokens.js";

export interface DiagramTheme {
  theme: "base";
  themeVariables: Record<string, string>;
}

export function diagramTheme(mode: ThemeMode): DiagramTheme {
  const p = paletteFor(mode);
  const block = p.panelBackground;
  const node = p.panelMuted;
  return {
    theme: "base",
    themeVariables: {
      fontFamily: fontStacks.chrome,
      fontSize: `${DIAGRAM_FONT_PX}px`,
      background: block,
      primaryColor: node,
      primaryBorderColor: p.border,
      primaryTextColor: p.ink,
      textColor: p.ink,
      nodeTextColor: p.ink,
      lineColor: p.inkMuted,
      secondaryColor: p.chromeRaised,
      tertiaryColor: p.chromeFill,
      clusterBkg: blendOver(p.ink, 0.04, block),
      clusterBorder: p.borderSoft,
      edgeLabelBackground: block,
      noteBkgColor: blendOver(p.accent, 0.12, block),
      noteBorderColor: p.accent,
      noteTextColor: p.ink,
      actorBkg: node,
      actorBorder: p.border,
      actorTextColor: p.ink,
      signalColor: p.inkMuted,
      signalTextColor: p.ink
    }
  };
}
