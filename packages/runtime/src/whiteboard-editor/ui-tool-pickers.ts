/** The pop-out pickers of the tool rail: pen ink, stickers, shapes, sticky color. */

import { WHITEBOARD_SHAPE_LABELS, WHITEBOARD_SHAPES } from "../whiteboard/whiteboard-shapes.js";
import type { Actions } from "./actions.js";
import { h } from "./dom.js";
import { shapeIcon } from "./icons.js";
import type { EditorStore, PenMode } from "./state.js";
import { iconButton, palette, type Popovers } from "./ui-kit.js";

export const PEN_ICONS: Record<PenMode, string> = {
  pen: "pen",
  highlighter: "highlighter",
  eraser: "eraser"
};

const STICKERS = [
  "👍",
  "👎",
  "❤️",
  "🎉",
  "🔥",
  "⭐",
  "✅",
  "❌",
  "❓",
  "❗",
  "💡",
  "🚀",
  "😀",
  "😂",
  "😍",
  "🤔",
  "😮",
  "😢",
  "👀",
  "🙌",
  "👏",
  "💯",
  "📌",
  "🎯"
];

/** Pen, highlighter, or eraser — and the ink color. */
export function penPicker(store: EditorStore, actions: Actions, popovers: Popovers): HTMLElement {
  const state = store.state;
  const pop = h("div", { class: "wb-surface wb-pop wb-pop-col" });
  const modes = h("div", { class: "wb-seg" });
  for (const [mode, label] of [
    ["pen", "Pen (P)"],
    ["highlighter", "Highlighter"],
    ["eraser", "Eraser (E)"]
  ] as const) {
    modes.append(
      iconButton(
        PEN_ICONS[mode],
        label,
        () => {
          popovers.close();
          actions.board.setPenMode(mode);
        },
        { active: state.penMode === mode }
      )
    );
  }
  pop.append(
    modes,
    palette(state.penColor, (hex) => {
      popovers.close();
      store.set({
        penColor: hex,
        tool: "draw",
        ...(state.penMode === "eraser" ? { penMode: "pen" as const } : {})
      });
    })
  );
  return pop;
}

/** Emoji stickers: pick one, then click the board to place it. */
export function emojiPicker(store: EditorStore, popovers: Popovers): HTMLElement {
  const pop = h("div", { class: "wb-surface wb-pop wb-emoji-grid is-wide" });
  for (const emoji of STICKERS) {
    pop.append(
      h("button", {
        class: `wb-emoji${store.state.emoji === emoji ? " is-active" : ""}`,
        text: emoji,
        attrs: { type: "button" },
        on: {
          click: (event) => {
            event.stopPropagation();
            popovers.close();
            store.set({ emoji, tool: "emoji", selection: [] }, "selection");
          }
        }
      })
    );
  }
  return pop;
}

export function shapePicker(store: EditorStore, actions: Actions, popovers: Popovers): HTMLElement {
  const pop = h("div", { class: "wb-surface wb-pop wb-shape-grid" });
  for (const shape of WHITEBOARD_SHAPES) {
    pop.append(
      iconButton(
        shapeIcon(shape),
        WHITEBOARD_SHAPE_LABELS[shape],
        () => {
          popovers.close();
          actions.setTool("shape", shape);
        },
        { active: store.state.tool === "shape" && store.state.shape === shape }
      )
    );
  }
  return pop;
}

export function stickyPicker(store: EditorStore, popovers: Popovers): HTMLElement {
  const pop = h("div", { class: "wb-surface wb-pop" });
  pop.append(
    palette(store.state.stickyColor, (hex) => {
      popovers.close();
      store.set({ stickyColor: hex, tool: "sticky" });
    })
  );
  return pop;
}
