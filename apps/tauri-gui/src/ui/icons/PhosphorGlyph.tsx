/**
 * Phosphor glyph renderer for the bundled icon font. Reuses the project icon
 * catalog (`domain/project-appearance`) so any catalog id (folder, gear, brain,
 * book-open, magnifying-glass, …) renders a consistent Phosphor glyph. Unknown
 * ids fall back to the folder default.
 */

import type { JSX } from "react";
import { resolveProjectIcon } from "../../domain/project-appearance.js";

/**
 * Chrome-glyph overlay for ids the project-icon catalog does not own.
 * Codepoints generated from the official Phosphor regular CSS and verified
 * against the bundled `theme/fonts/Phosphor.ttf` cmap.
 */
const UI_GLYPHS: Readonly<Record<string, number>> = {
  plus: 0xe3d4,
  "magnifying-glass": 0xe30c,
  presentation: 0xe654,
  pencil: 0xe3ae,
  "pencil-simple": 0xe3b4,
  "grid-corners": 0xe464,
  "app-window": 0xe5da,
  trash: 0xe4a6,
  check: 0xe182,
  x: 0xe4f6,
  "x-circle": 0xe4f8,
  key: 0xe2d6,
  "sign-out": 0xe42a,
  "upload-simple": 0xe4c0,
  "caret-down": 0xe136,
  "caret-up": 0xe13c,
  "caret-right": 0xe13a,
  "chat-circle": 0xe168,
  chats: 0xe17c,
  clock: 0xe19a,
  "circle-notch": 0xeb44,
  sparkle: 0xe6a2,
  "arrow-clockwise": 0xe036,
  "arrow-u-up-left": 0xe08a,
  copy: 0xe1ca,
  "git-branch": 0xe278,
  "arrow-square-out": 0xe5de,
  "arrow-square-in": 0xe5dc,
  "download-simple": 0xe20c,
  "tray-arrow-down": 0xe010,
  "check-circle": 0xe184,
  warning: 0xe4e0,
  "warning-circle": 0xe4e2,
  "wifi-slash": 0xe4f2,
  "lightning-slash": 0xe2e0,
  question: 0xe3e8,
  circle: 0xe18a,
  lightning: 0xe2de,
  "pencil-simple-line": 0xebc6,
  stop: 0xe46c,
  "arrow-up": 0xe08e,
  "arrow-down": 0xe03e,
  "paper-plane-tilt": 0xe398,
  paperclip: 0xe39a,
  terminal: 0xe47e,
  hash: 0xe2a2,
  user: 0xe4c2,
  flag: 0xe244,
  cpu: 0xe610,
  stack: 0xe466,
  info: 0xe2ce,
  lock: 0xe2fa,
  eye: 0xe220,
  "lock-open": 0xe306,
  "push-pin": 0xe3e2,
  "plus-circle": 0xe3d6,
  keyboard: 0xe2d8,
  shield: 0xe40a,
  waveform: 0xe802,
  "microphone-slash": 0xe328,
  gauge: 0xe628,
  "sliders-horizontal": 0xe434,
  "device-mobile": 0xe1e0,
  "device-tablet": 0xe1e6,
  desktop: 0xe560,
  "puzzle-piece": 0xe596,
  "arrow-right": 0xe06c,
  "caret-up-down": 0xe140,
  feather: 0xe9c0,
  plug: 0xe946,
  microphone: 0xe326,
  link: 0xe2e2,
  play: 0xe3d0,
  "play-circle": 0xe3d2,
  pause: 0xe39e,
  "arrows-out": 0xe0a2,
  "arrows-in": 0xe09a,
  image: 0xe2ca,
  "file-text": 0xe23a,
  /** Phosphor regular `ph-storefront` (2.1.1). */
  storefront: 0xe470,
  /** Phosphor regular `ph-seal-check`. */
  "seal-check": 0xe606,
  /** Phosphor regular `ph-star`. */
  star: 0xe46a,
  /** Phosphor regular `ph-circle-half` — reliability Auto (Swift lefthalf.filled). */
  "circle-half": 0xe18c,
  /* Settings chrome (Swift SF Symbol stand-ins). Codepoints resolved from the
     bundled font's own GSUB name ligatures, not a web-CSS table. */
  books: 0xe758,
  "speaker-high": 0xe44a,
  "arrow-line-down": 0xe05c,
  "hand-palm": 0xe57e,
  "arrows-clockwise": 0xe094,
  "head-circuit": 0xe7d4,
  "paint-brush-broad": 0xe590,
  "arrow-circle-right": 0xe02e,
  "arrow-counter-clockwise": 0xe038,
  pulse: 0xe000,
  "tree-structure": 0xe67c,
  package: 0xe390,
  archive: 0xe00c,
  export: 0xeaf0,
  timer: 0xe492,
  "magic-wand": 0xe6b6,
  translate: 0xe4a2,
  "list-bullets": 0xe2f2,
  "hard-drives": 0xe2a0,
  headphones: 0xe2a6,
  "file-code": 0xe914,
  "brackets-curly": 0xe860,
  "chat-text": 0xe17a,
  /* Toolbar actions (contracts/ui-actions.json), resolved via GSUB ligatures. */
  "cursor-click": 0xe7c8,
  cursor: 0xe1dc,
  "arrow-u-up-right": 0xe08c,
  "arrow-bend-up-right": 0xe026,
  "caret-left": 0xe138,
  /* Composer chrome — codepoints verified by rendering the bundled font. */
  book: 0xe0e2,
  command: 0xe1c4,
  hourglass: 0xe2b2,
  "check-square": 0xe186,
  /* Utility views (Skills / MCP / Providers) — resolved via GSUB ligatures. */
  "file-plus": 0xe236,
  /* Inspector (Swift tab / tree symbols) — resolved via GSUB ligatures. */
  article: 0xe0a8,
  rows: 0xe5a2,
  images: 0xe836,
  tray: 0xe4aa,
  "map-trifold": 0xe31a,
  file: 0xe230,
  "file-html": 0xeb38,
  "file-css": 0xeb34,
  broadcast: 0xe0f2,
  "arrow-elbow-down-left": 0xe044,
  /* App-shell chrome (window controls, app menu, switcher) — GSUB ligatures. */
  list: 0xe2f0,
  minus: 0xe32a,
  square: 0xe45e,
  "copy-simple": 0xe1cc,
  "sidebar-simple": 0xec24,
  "arrow-up-right": 0xe092,
  "clock-counter-clockwise": 0xe1a0,
  code: 0xe1bc,
  "folder-plus": 0xe258,
  folders: 0xe260,
  "stop-circle": 0xe46e,
  "note-pencil": 0xe34c,
  /* Chat Overview (plan rows, tab glyph) — resolved via GSUB ligatures. */
  "squares-four": 0xe464,
  "list-checks": 0xeadc,
  "circle-dashed": 0xe602,
  "minus-circle": 0xe32c,
  /* Workbench (git strip, browser pane) — resolved via GSUB ligatures. */
  "arrow-left": 0xe058,
  "dots-three": 0xe1fe,
  "text-b": 0xe5be,
  "text-align-left": 0xe484,
  "text-align-center": 0xe480,
  "text-align-right": 0xe486,
  "git-pull-request": 0xe282,
  /* Incognito chat (Swift `MokunSymbol.incognito`) — resolved via GSUB ligatures. */
  ghost: 0xe62a
};

export interface PhosphorGlyphProps {
  id: string;
  size?: number;
}

export function PhosphorGlyph({ id, size = 14 }: PhosphorGlyphProps): JSX.Element {
  const ui = UI_GLYPHS[id];
  const entry = ui === undefined ? resolveProjectIcon(id) : { id, codePoint: ui };
  return (
    <span
      aria-hidden="true"
      data-phosphor={entry.id}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        fontFamily: "Phosphor",
        fontSize: size,
        lineHeight: 1,
        // CoreText paints this same font slightly fuller than Chromium at
        // small sizes. Optical scaling keeps the layout box exact while the
        // visible glyph weight/footprint matches the Swift client more closely.
        transform: "scale(1.08)",
        transformOrigin: "center"
      }}
    >
      {String.fromCodePoint(entry.codePoint)}
    </span>
  );
}
