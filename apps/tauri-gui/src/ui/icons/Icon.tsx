/**
 * Structured icon mapping for presentation icon IDs, rendered with the
 * bundled Phosphor regular font (the same face the Swift client uses for
 * project icons). The runtime resolves tool names to semantic IDs once
 * (`resolveToolPresentationIcon`); this component maps IDs to Phosphor
 * codepoints — never back to tool names. Unknown IDs fall back to `"tool"`.
 *
 * MCP is the exception: it renders the official vector logomark (tinted),
 * mirroring the Swift `MokunSymbolImage` rather than a generic glyph.
 */

import type { CSSProperties, JSX } from "react";
import { PRESENTATION_ICONS, type PresentationIcon } from "../../domain/presentation.js";
import { iconSizes } from "../theme/tokens.js";

/** Phosphor regular codepoints (generated from @phosphor-icons/web 2.1.1). */
const GLYPHS: Record<Exclude<PresentationIcon, "mcp">, number> = {
  read: 0xe0e6, // book-open
  write: 0xebc6, // pencil-simple-line (SF `pencil.line`)
  terminal: 0xeae8, // terminal-window
  web: 0xe288, // globe
  search: 0xe30c, // magnifying-glass (a search of the project)
  git: 0xe278, // git-branch
  document: 0xe23a, // file-text
  browser: 0xe0f4, // browser
  memory: 0xe74e, // brain
  image: 0xe2ca, // image
  tool: 0xe5d4 // wrench
};

export interface IconProps {
  /** Wire icon id; unknown values resolve to `"tool"`. */
  id: string;
  size?: number;
}

export function resolveIconId(id: string): PresentationIcon {
  return (PRESENTATION_ICONS as readonly string[]).includes(id) ? (id as PresentationIcon) : "tool";
}

const maskedLogomark = (size: number): CSSProperties => ({
  display: "inline-block",
  width: size,
  height: size,
  backgroundColor: "currentColor",
  WebkitMaskImage: "url(/mcp-logo.svg)",
  maskImage: "url(/mcp-logo.svg)",
  WebkitMaskRepeat: "no-repeat",
  maskRepeat: "no-repeat",
  WebkitMaskPosition: "center",
  maskPosition: "center",
  WebkitMaskSize: "contain",
  maskSize: "contain"
});

export function Icon({ id, size = iconSizes.inline }: IconProps): JSX.Element {
  const resolved = resolveIconId(id);
  if (resolved === "mcp") {
    return (
      <span aria-hidden="true" data-icon="mcp" data-size={size} style={maskedLogomark(size)} />
    );
  }
  return (
    <span
      aria-hidden="true"
      data-icon={resolved}
      data-size={size}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        fontFamily: "Phosphor",
        fontSize: size,
        lineHeight: 1
      }}
    >
      {String.fromCodePoint(GLYPHS[resolved])}
    </span>
  );
}
