/** The menu of one slide in the strip: move, duplicate, delete. The last slide cannot be deleted. */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { SlideActions } from "./design-slide-actions.js";

export interface SlideMenuAt {
  index: number;
  x: number;
  y: number;
}

export function DesignSlideMenu(props: {
  mode: ThemeMode;
  at: SlideMenuAt;
  count: number;
  /** How many slides Duplicate and Delete take. */
  taken: number;
  actions: SlideActions;
  onClose: () => void;
}): JSX.Element {
  const { at, count, actions } = props;
  const keepsOne = props.taken >= count;
  const item = (id: string, label: string, run: () => void, disabled = false): MenuEntry => ({
    kind: "item",
    id,
    label,
    disabled,
    onSelect: run
  });
  const entries: MenuEntry[] = [
    item("up", uiText("designSlides.moveUp"), () => actions.move(at.index, -1), at.index === 0),
    item(
      "down",
      uiText("designSlides.moveDown"),
      () => actions.move(at.index, 1),
      at.index === count - 1
    ),
    { kind: "separator", id: "change" },
    item("duplicate", uiText("designSlides.duplicate"), () =>
      actions.change("duplicate", at.index)
    ),
    {
      ...item(
        "delete",
        uiText("designSlides.delete"),
        () => actions.change("delete", at.index),
        keepsOne
      ),
      destructive: true
    } as MenuEntry,
    ...(keepsOne
      ? [
          {
            kind: "header",
            id: "keeps",
            label: uiText("designSlides.keepsOne"),
            note: true
          } as const
        ]
      : [])
  ];
  return (
    <ContextMenu
      mode={props.mode}
      label={uiText("designSlides.label")}
      x={at.x}
      y={at.y}
      entries={entries}
      onClose={props.onClose}
    />
  );
}
