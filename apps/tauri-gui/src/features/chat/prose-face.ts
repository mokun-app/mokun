/**
 * The face of chat body text — the Tauri twin of `ProseFace` (MokunGUIKit).
 * Chat is read like a page and keeps the serif; Code is scanned (paths,
 * identifiers, short status lines), so its body is set in the chrome sans.
 * Headings and titles stay serif on both surfaces. Every body-text site (answer
 * flow, user bubble, composer, table cells, footnotes) takes its font, size and
 * line height from `bodyText`; none decides serif or sans on its own.
 */

import { createContext, useContext } from "react";
import { PROSE_BODY_CLASS, fontStacks, proseMatchedSize } from "../../ui/theme/tokens.js";
import type { ChatSurface } from "./chat-surface.js";
import {
  FLOW_LINE_BOX_RATIO,
  PROSE_LINE_SPACING_SCALE,
  flowBlockTrim,
  proseLineHeight,
  textBlockTrim
} from "./markdown-prose-metrics.js";

export type ProseFace = "serif" | "sans";

/** Body face of a surface (Swift `ProseFace.body(isCodeSurface:)`). */
export function proseFaceFor(surface: ChatSurface): ProseFace {
  return surface === "code" ? "sans" : "serif";
}

/**
 * Defaults to serif: markdown also renders outside the transcript (agent cards,
 * previews), and those keep the serif. Only the transcript stage and the
 * composer set it from their surface.
 */
export const ProseFaceContext = createContext<ProseFace>("serif");

export function useProseFace(): ProseFace {
  return useContext(ProseFaceContext);
}

/**
 * Point size of body text at a nominal size (Swift `ProseFace.bodyPoints`): the
 * sans has the taller x-height and reads about 2 px larger than the serif, so
 * it sits two under it.
 */
export function faceSize(face: ProseFace, size: number): number {
  return face === "sans" ? proseMatchedSize(size) : size;
}

export interface BodyText {
  face: ProseFace;
  fontFamily: string;
  /** The serif needs `mokun-prose-body` (stroke, tracking that offset Pagella); the sans must not have it. */
  className: string | undefined;
  fontSize: number;
  /** CSS line height in px: the face's natural box plus the role's line spacing. */
  lineHeight: number;
  /** Negative block margin for answer-flow text (`flowBlockTrim`). */
  flowTrim: number;
  /** Negative block margin for single-box text such as the bubble (`textBlockTrim`). */
  textTrim: number;
}

export interface BodyTextOptions {
  /** Extra leading as a fraction of the size; the answer's by default. */
  spacingScale?: number;
  /** Serif line box per point: the answer flow's by default (SwiftUI `Text` is `PROSE_LINE_BOX_RATIO`). */
  serifBoxRatio?: number;
}

/** The body text style of `face` at a chat font size. */
export function bodyText(
  face: ProseFace,
  chatFontSize: number,
  {
    spacingScale = PROSE_LINE_SPACING_SCALE,
    serifBoxRatio = FLOW_LINE_BOX_RATIO
  }: BodyTextOptions = {}
): BodyText {
  const fontSize = faceSize(face, chatFontSize);
  return {
    face,
    fontFamily: face === "sans" ? fontStacks.chrome : fontStacks.proseText,
    className: face === "sans" ? undefined : PROSE_BODY_CLASS,
    fontSize,
    lineHeight: proseLineHeight(fontSize, fontSize, spacingScale, serifBoxRatio, face),
    flowTrim: flowBlockTrim(fontSize, face),
    textTrim: textBlockTrim(fontSize, spacingScale, fontSize, face)
  };
}

/**
 * Headings stay serif on both surfaces; on a sans body they must say so, as
 * they would otherwise inherit the body face. Nothing on a serif body.
 */
export function headingFaceStyle(face: ProseFace): {
  fontFamily: string;
  className: string;
} | null {
  return face === "sans" ? { fontFamily: fontStacks.proseText, className: PROSE_BODY_CLASS } : null;
}
