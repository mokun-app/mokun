/**
 * Selection-bar controls beyond formatting: arrange (align, distribute),
 * group, lock, reactions, table rows / columns, card details, and text
 * alignment. Each control calls one Actions command.
 */

import { WHITEBOARD_LIMITS, type WhiteboardElement } from "../whiteboard/whiteboard-spec-types.js";
import type { Actions } from "./actions.js";
import { limitField } from "./ui-limits.js";
import { h } from "./dom.js";
import { iconButton, palette, type Popovers } from "./ui-kit.js";

export const REACTIONS = ["👍", "❤️", "🎉", "😂", "🤔", "👀", "🔥", "✅"];

function popover(popovers: Popovers, anchor: HTMLElement, build: () => HTMLElement): void {
  popovers.toggle(anchor, build, "above");
}

/** Align / distribute menu for two or more items (Miro's arrange). */
export function arrangeButton(
  actions: Actions,
  popovers: Popovers,
  count: number
): HTMLButtonElement {
  const button: HTMLButtonElement = iconButton("alignLeft", "Align & distribute", () =>
    popover(popovers, button, () => {
      const pop = h("div", { class: "wb-surface wb-pop wb-pop-col" });
      const row = (items: Array<[string, string, () => void]>) => {
        const line = h("div", { class: "wb-seg" });
        for (const [icon, title, run] of items)
          line.append(
            iconButton(icon, title, () => {
              popovers.close();
              run();
            })
          );
        return line;
      };
      pop.append(
        h("div", { class: "wb-pop-label", text: "Align" }),
        row([
          ["alignLeft", "Left", () => actions.board.align("left")],
          ["alignCenter", "Center", () => actions.board.align("center")],
          ["alignRight", "Right", () => actions.board.align("right")]
        ]),
        row([
          ["alignTop", "Top", () => actions.board.align("top")],
          ["alignMiddle", "Middle", () => actions.board.align("middle")],
          ["alignBottom", "Bottom", () => actions.board.align("bottom")]
        ])
      );
      if (count >= 3) {
        pop.append(
          h("div", { class: "wb-pop-label", text: "Distribute" }),
          row([
            ["distributeX", "Horizontally", () => actions.board.distribute("x")],
            ["distributeY", "Vertically", () => actions.board.distribute("y")]
          ])
        );
      }
      return pop;
    })
  );
  return button;
}

export function groupButton(actions: Actions, grouped: boolean): HTMLButtonElement {
  return grouped
    ? iconButton("ungroup", "Ungroup (⇧⌘G)", () => actions.board.ungroup())
    : iconButton("group", "Group (⌘G)", () => actions.board.group());
}

export function lockButton(actions: Actions, locked: boolean): HTMLButtonElement {
  return iconButton(
    locked ? "lock" : "unlock",
    locked ? "Unlock (⇧⌘L)" : "Lock (⇧⌘L)",
    () => actions.board.toggleLock(),
    { active: locked }
  );
}

export function reactButton(actions: Actions, popovers: Popovers): HTMLButtonElement {
  const button: HTMLButtonElement = iconButton("smile", "React", () =>
    popover(popovers, button, () => {
      const pop = h("div", { class: "wb-surface wb-pop wb-emoji-grid" });
      for (const emoji of REACTIONS) {
        pop.append(
          h("button", {
            class: "wb-emoji",
            text: emoji,
            attrs: { type: "button" },
            on: {
              click: (event) => {
                event.stopPropagation();
                popovers.close();
                actions.board.react(emoji);
              }
            }
          })
        );
      }
      return pop;
    })
  );
  return button;
}

export function tableControls(actions: Actions, header: boolean): HTMLElement[] {
  return [
    iconButton("rowAdd", "Add row", () => actions.board.tableRow(true)),
    iconButton("rowRemove", "Remove last row", () => actions.board.tableRow(false)),
    iconButton("colAdd", "Add column", () => actions.board.tableColumn(true)),
    iconButton("colRemove", "Remove last column", () => actions.board.tableColumn(false)),
    iconButton("header", "Header row", () => actions.board.tableHeader(), { active: header })
  ];
}

/** Card color and a details form (description, assignee, due date). */
export function cardControls(
  actions: Actions,
  popovers: Popovers,
  card: Extract<WhiteboardElement, { kind: "card" }>
): HTMLElement[] {
  const color: HTMLButtonElement = h(
    "button",
    {
      class: "wb-color-btn",
      title: "Card color",
      attrs: { type: "button" },
      on: {
        click: (event) => {
          event.stopPropagation();
          popover(popovers, color, () => {
            const pop = h("div", { class: "wb-surface wb-pop" });
            pop.append(palette(card.color, (hex) => actions.board.card({ color: hex })));
            return pop;
          });
        }
      }
    },
    h("span", { style: { background: card.color } })
  );
  const details: HTMLButtonElement = iconButton("sliders", "Card details", () =>
    popover(popovers, details, () => {
      const pop = h("div", { class: "wb-surface wb-pop wb-pop-col wb-card-form" });
      const text = h("textarea", {
        class: "wb-field",
        attrs: { placeholder: "Description", rows: "3" }
      });
      limitField(text, WHITEBOARD_LIMITS.cardTextChars);
      text.value = card.text ?? "";
      text.addEventListener("input", () => actions.board.card({ text: text.value }));
      const assignee = h("input", {
        class: "wb-input",
        attrs: { placeholder: "Assignee", type: "text" }
      });
      limitField(assignee, WHITEBOARD_LIMITS.assigneeChars);
      assignee.value = card.assignee ?? "";
      assignee.addEventListener("input", () => actions.board.card({ assignee: assignee.value }));
      const due = h("input", {
        class: "wb-input",
        attrs: { type: "date", "aria-label": "Due date" }
      });
      due.value = card.due ?? "";
      due.addEventListener("change", () => actions.board.card({ due: due.value }));
      for (const field of [text, assignee, due])
        field.addEventListener("keydown", (event) => event.stopPropagation());
      pop.append(h("div", { class: "wb-pop-label", text: "Details" }), text, assignee, due);
      return pop;
    })
  );
  return [color, details];
}

/** Left / center / right for text, stickies, and shapes. */
export function alignControls(actions: Actions, current: string): HTMLElement {
  const group = h("div", { class: "wb-seg" });
  for (const [align, icon] of [
    ["left", "textLeft"],
    ["center", "textCenter"],
    ["right", "textRight"]
  ] as const) {
    group.append(
      iconButton(icon, `Align ${align}`, () => actions.format({ align }), {
        active: current === align
      })
    );
  }
  return group;
}
