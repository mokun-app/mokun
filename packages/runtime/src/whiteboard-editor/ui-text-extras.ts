/**
 * Text-bar extras: the type-face picker and the link editor. While text is
 * being typed, a link goes on the selected words (the rich field keeps its
 * caret: the popover is marked `data-keeps-editing`); otherwise on the whole
 * text of the selection. Links are https only.
 */

import { WHITEBOARD_FONT_STACK } from "../whiteboard/whiteboard-design.js";
import type { WhiteboardFont } from "../whiteboard/whiteboard-spec-types.js";
import { linkOf, normalizeHref } from "./commands-format.js";
import { h } from "./dom.js";
import { iconButton } from "./ui-kit.js";
import type { FormatScope } from "./ui-format.js";

const FACES: Array<{ label: string; font: Exclude<WhiteboardFont, "editorial"> | null }> = [
  { label: "Default", font: null },
  { label: "Sans", font: "sans" },
  { label: "Serif", font: "serif" },
  { label: "Mono", font: "mono" }
];

/** "Aa" in the current face; the menu shows each face in itself. */
export function fontPicker(scope: FormatScope): HTMLButtonElement {
  const first = scope.first;
  const current =
    first && (first.kind === "text" || first.kind === "sticky" || first.kind === "shape")
      ? first.font
      : undefined;
  const face =
    FACES.find((entry) => entry.font === (current === "editorial" ? null : (current ?? null))) ??
    FACES[0]!;
  const button: HTMLButtonElement = h(
    "button",
    {
      class: "wb-select wb-font",
      title: "Font",
      attrs: { type: "button" },
      on: {
        click: (event) => {
          event.stopPropagation();
          scope.popovers.toggle(
            button,
            () => {
              const menu = scope.popovers.menu(
                FACES.map((entry) => ({
                  label: entry.label,
                  checked: entry === face,
                  ...(entry.font ? { font: WHITEBOARD_FONT_STACK[entry.font] } : {}),
                  run: () => scope.actions.format({ font: entry.font })
                }))
              );
              menu.classList.add("is-compact");
              return menu;
            },
            "above"
          );
        }
      }
    },
    h("span", {
      text: "Aa",
      style: face.font ? { fontFamily: WHITEBOARD_FONT_STACK[face.font] } : {}
    }),
    h("span", { class: "wb-caret" })
  );
  return button;
}

/** The address field of the link popover: Enter applies, Escape returns to the text. */
function linkInput(
  scope: FormatScope,
  current: string | undefined,
  apply: (href: string | undefined) => void
): HTMLInputElement {
  const input = h("input", {
    class: "wb-input",
    attrs: {
      type: "url",
      placeholder: "https://…",
      "aria-label": "Link address",
      spellcheck: "false"
    }
  });
  input.value = current ?? "";
  input.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      apply(normalizeHref(input.value));
    } else if (event.key === "Escape") {
      event.preventDefault();
      scope.popovers.close();
      scope.actions.hooks.linkEditing(null);
    }
  });
  return input;
}

/** Apply, and for an existing link Open and Remove. */
function linkRow(
  scope: FormatScope,
  current: string | undefined,
  input: HTMLInputElement,
  apply: (href: string | undefined) => void,
  remove: () => void
): HTMLDivElement {
  const row = h("div", { class: "wb-link-row" });
  row.append(
    h("button", {
      class: "wb-primary",
      text: "Apply",
      attrs: { type: "button" },
      on: {
        click: (event) => {
          event.stopPropagation();
          apply(normalizeHref(input.value));
        }
      }
    })
  );
  if (current) {
    row.append(
      h("button", {
        class: "wb-text-btn",
        text: "Open",
        attrs: { type: "button" },
        on: {
          click: (event) => {
            event.stopPropagation();
            scope.actions.board.openLink(current);
          }
        }
      }),
      h("button", {
        class: "wb-text-btn is-danger",
        text: "Remove",
        attrs: { type: "button" },
        on: {
          click: (event) => {
            event.stopPropagation();
            remove();
          }
        }
      })
    );
  }
  return row;
}

/** The link popover: label, address field, hint for a non-https address, and its buttons. */
function linkEditor(scope: FormatScope, current: string | undefined): HTMLDivElement {
  const pop = h("div", {
    class: "wb-surface wb-pop wb-pop-col wb-link-pop",
    attrs: { "data-keeps-editing": "" }
  });
  const hint = h("div", { class: "wb-hint" });
  let removing = false;
  const apply = (href: string | undefined) => {
    if (input.value.trim() && href === undefined && !removing) {
      hint.textContent = "Use an https:// address";
      input.focus();
      return;
    }
    scope.popovers.close();
    if (!scope.actions.hooks.linkEditing(href)) scope.actions.board.link(href);
  };
  const input = linkInput(scope, current, apply);
  const row = linkRow(scope, current, input, apply, () => {
    removing = true;
    apply(undefined);
  });
  pop.append(h("div", { class: "wb-pop-label", text: "Link" }), input, hint, row);
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  return pop;
}

/** Link button + editor popover (URL field, Apply, Open, Remove). ⌘K clicks it. */
export function linkButton(scope: FormatScope): HTMLButtonElement {
  const current = linkOf(scope.first);
  const button: HTMLButtonElement = iconButton(
    "link",
    current ? `Link: ${current}` : "Link (⌘K)",
    () => {
      scope.popovers.toggle(button, () => linkEditor(scope, current), "above");
    },
    { active: current !== undefined }
  );
  button.dataset.linkButton = "";
  return button;
}
