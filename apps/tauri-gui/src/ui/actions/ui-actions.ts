/**
 * The toolbar actions every client words and draws alike
 * (`contracts/ui-actions.json`; `ui-actions.test.ts` pins this table to it).
 * A call site asks for the action, never for its own label or glyph.
 */

import { uiText } from "../../i18n/ui-text.js";

type ActionKey =
  | "actions.paneFill"
  | "actions.paneFillOn"
  | "actions.elementSelect"
  | "actions.elementSelectOn"
  | "actions.designBack"
  | "actions.modeEdit"
  | "actions.modeComment"
  | "actions.modeOperate"
  | "actions.panel"
  | "actions.panelOn"
  | "actions.comment"
  | "actions.controls"
  | "actions.applyEdit"
  | "actions.sendAgain"
  | "actions.present"
  | "actions.export"
  | "actions.toChat"
  | "actions.toCode"
  | "actions.openInDesign"
  | "actions.improveInDesign"
  | "actions.compareWithApp"
  | "actions.pageReload"
  | "actions.messageRegenerate"
  | "actions.messageFork"
  | "actions.fileMention"
  | "actions.messageCopy"
  | "actions.messageEdit"
  | "actions.messageRestore";

interface ActionFace {
  readonly label: ActionKey;
  readonly glyph: string;
}

interface ActionEntry extends ActionFace {
  /** The toggle's pressed state; absent for a plain action. */
  readonly on?: ActionFace;
}

export const UI_ACTIONS = {
  "pane.fill": {
    label: "actions.paneFill",
    glyph: "arrows-out",
    on: { label: "actions.paneFillOn", glyph: "arrows-in" }
  },
  "element.select": {
    label: "actions.elementSelect",
    glyph: "cursor-click",
    on: { label: "actions.elementSelectOn", glyph: "cursor-click" }
  },
  "design.back": { label: "actions.designBack", glyph: "caret-left" },
  "design.mode.edit": { label: "actions.modeEdit", glyph: "pencil-simple" },
  "design.mode.comment": { label: "actions.modeComment", glyph: "chat-text" },
  "design.mode.operate": { label: "actions.modeOperate", glyph: "play" },
  "design.panel": {
    label: "actions.panel",
    glyph: "sidebar-simple",
    on: { label: "actions.panelOn", glyph: "sidebar-simple" }
  },
  "design.comment": { label: "actions.comment", glyph: "chats" },
  "design.controls": { label: "actions.controls", glyph: "sliders-horizontal" },
  "design.applyEdit": { label: "actions.applyEdit", glyph: "check" },
  "design.sendAgain": { label: "actions.sendAgain", glyph: "paper-plane-tilt" },
  "design.present": { label: "actions.present", glyph: "presentation" },
  "design.export": { label: "actions.export", glyph: "download-simple" },
  "design.toChat": { label: "actions.toChat", glyph: "chat-circle" },
  "design.toCode": { label: "actions.toCode", glyph: "code" },
  "design.open": { label: "actions.openInDesign", glyph: "paint-brush-broad" },
  "design.improveInDesign": { label: "actions.improveInDesign", glyph: "sparkle" },
  "design.compareWithApp": { label: "actions.compareWithApp", glyph: "images" },
  "page.reload": { label: "actions.pageReload", glyph: "arrow-clockwise" },
  "message.regenerate": { label: "actions.messageRegenerate", glyph: "arrow-clockwise" },
  "message.fork": { label: "actions.messageFork", glyph: "git-branch" },
  "file.mention": { label: "actions.fileMention", glyph: "hash" },
  "message.copy": { label: "actions.messageCopy", glyph: "copy" },
  "message.edit": { label: "actions.messageEdit", glyph: "pencil" },
  "message.restore": { label: "actions.messageRestore", glyph: "arrow-u-up-left" }
} as const satisfies Record<string, ActionEntry>;

/** The icon-only concepts: their words are too generic to be labels, so only the glyph is shared. */
export const UI_GLYPHS = {
  close: "x",
  more: "dots-three",
  back: "caret-left"
} as const;

export type UiActionId = keyof typeof UI_ACTIONS;

/** The action's label and glyph; `on` selects the toggle's pressed face. */
export function uiAction(id: UiActionId, on = false): { label: string; glyph: string } {
  const entry: ActionEntry = UI_ACTIONS[id];
  const face = on && entry.on ? entry.on : entry;
  return { label: uiText(face.label), glyph: face.glyph };
}
