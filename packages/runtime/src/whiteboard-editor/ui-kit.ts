/** Shared chrome widgets: icon buttons, one-at-a-time popovers/menus, palette. */

import { h, svg } from "./dom.js";
import { iconMarkup } from "./icons.js";

export function iconButton(
  icon: string,
  title: string,
  onClick: (event: MouseEvent) => void,
  options: {
    active?: boolean;
    danger?: boolean;
    disabled?: boolean;
    small?: boolean;
    badge?: number;
  } = {}
): HTMLButtonElement {
  const button = h("button", {
    class: `wb-btn${options.active ? " is-active" : ""}${options.danger ? " is-danger" : ""}${options.small ? " is-small" : ""}`,
    title,
    attrs: { type: "button" },
    on: {
      click: (event) => {
        event.stopPropagation();
        onClick(event);
      }
    }
  });
  button.append(svg(iconMarkup(icon, options.small ? 16 : 18)));
  if (options.disabled) button.disabled = true;
  if (options.badge) button.append(h("span", { class: "wb-badge", text: String(options.badge) }));
  return button;
}

export function separator(): HTMLDivElement {
  return h("div", { class: "wb-sep" });
}

export interface MenuItem {
  label: string;
  icon?: string;
  /** Picker menus: a check before the current value (others keep the column). */
  checked?: boolean;
  /** Label face (the font picker shows each face in itself). */
  font?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  run(): void;
}

/** One floating layer (menu / popover) open at a time; closes on outside press or Escape. */
export class Popovers {
  private open: HTMLElement | undefined;
  private anchor: HTMLElement | undefined;

  constructor(private readonly host: HTMLElement) {
    host.addEventListener(
      "pointerdown",
      (event) => {
        if (!this.open) return;
        const path = event.composedPath();
        if (!path.includes(this.open) && (!this.anchor || !path.includes(this.anchor)))
          this.close();
      },
      true
    );
    host.addEventListener(
      "keydown",
      (event) => {
        if (this.open && event.key === "Escape") {
          event.stopPropagation();
          this.close();
        }
      },
      true
    );
  }

  get isOpen(): boolean {
    return this.open !== undefined;
  }

  close(): void {
    this.open?.remove();
    this.open = undefined;
    this.anchor = undefined;
  }

  toggle(
    anchor: HTMLElement,
    build: () => HTMLElement,
    placement: "below" | "above" | "right" | "left" = "below"
  ): void {
    if (this.open && this.anchor === anchor) {
      this.close();
      return;
    }
    this.show(build(), anchor.getBoundingClientRect(), placement, anchor);
  }

  /** Show at a viewport rect (context menus pass the pointer point). */
  show(
    node: HTMLElement,
    at:
      | DOMRect
      | { left: number; top: number; right: number; bottom: number; width: number; height: number },
    placement: "below" | "above" | "right" | "left",
    anchor?: HTMLElement
  ): void {
    this.close();
    this.open = node;
    this.anchor = anchor;
    const bounds = this.host.getBoundingClientRect();
    node.style.visibility = "hidden";
    this.host.append(node);
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    // Flip to the other side when the preferred one has no room.
    if (placement === "above" && at.top - height - 8 < bounds.top + 8) placement = "below";
    else if (
      placement === "below" &&
      at.bottom + height + 8 > bounds.bottom - 8 &&
      at.top - height - 8 >= bounds.top + 8
    )
      placement = "above";
    let left =
      placement === "right"
        ? at.right + 8
        : placement === "left"
          ? at.left - width - 8
          : at.left + at.width / 2 - width / 2;
    let top =
      placement === "below"
        ? at.bottom + 8
        : placement === "above"
          ? at.top - height - 8
          : at.top + at.height / 2 - height / 2;
    left = Math.min(Math.max(8, left - bounds.left), bounds.width - width - 8);
    top = Math.min(Math.max(8, top - bounds.top), bounds.height - height - 8);
    node.style.left = `${left}px`;
    node.style.top = `${top}px`;
    node.style.visibility = "";
  }

  menu(items: Array<MenuItem | "separator">): HTMLDivElement {
    const node = h("div", { class: "wb-surface wb-menu", attrs: { role: "menu" } });
    for (const item of items) {
      if (item === "separator") {
        if (node.lastElementChild && node.lastElementChild.tagName !== "HR") node.append(h("hr"));
        continue;
      }
      const button = h("button", {
        class: item.danger ? "is-danger" : "",
        attrs: { type: "button", role: "menuitem" },
        on: {
          click: (event) => {
            event.stopPropagation();
            this.close();
            // The menu node is gone: keep keyboard focus on the board — unless a text field is being edited.
            const active = (this.host.getRootNode() as Document | ShadowRoot).activeElement;
            if (!(active instanceof HTMLTextAreaElement)) this.host.focus({ preventScroll: true });
            item.run();
          }
        }
      });
      if (item.icon) button.append(svg(iconMarkup(item.icon, 16)));
      else if (item.checked !== undefined) {
        const mark = svg(iconMarkup("check", 16));
        if (!item.checked) mark.style.visibility = "hidden";
        button.append(mark);
      }
      button.append(
        h("span", { text: item.label, ...(item.font ? { style: { fontFamily: item.font } } : {}) })
      );
      if (item.shortcut) button.append(h("span", { class: "wb-key", text: item.shortcut }));
      if (item.disabled) button.disabled = true;
      node.append(button);
    }
    if (node.lastElementChild?.tagName === "HR") node.lastElementChild.remove();
    return node;
  }
}

export const PALETTE = [
  "#1a1a1a",
  "#5f6b7a",
  "#ffffff",
  "#e0501a",
  "#f2a33a",
  "#f5d33d",
  "#43a047",
  "#1e88e5",
  "#6d4dd3",
  "#d63d87",
  "#fef3bd",
  "#fcc2d7",
  "#d3f9d8",
  "#d0ebff",
  "#e5dbff",
  "#ffd8a8",
  "#e9ecef",
  "#2f6fde"
];

export function palette(
  current: string | undefined,
  onPick: (hex: string) => void
): HTMLDivElement {
  const grid = h("div", { class: "wb-swatches" });
  for (const hex of PALETTE) {
    grid.append(
      h("button", {
        class: `wb-swatch${current?.toLowerCase() === hex ? " is-active" : ""}`,
        title: hex,
        attrs: { type: "button" },
        style: { background: hex },
        on: {
          click: (event) => {
            event.stopPropagation();
            onPick(hex);
          }
        }
      })
    );
  }
  const custom = h("input", {
    attrs: {
      type: "color",
      value: current && /^#[0-9a-f]{6}$/i.test(current) ? current : "#1a1a1a",
      title: "Custom color"
    }
  });
  custom.addEventListener("input", () => onPick(custom.value.toLowerCase()));
  custom.style.cssText =
    "width:26px;height:26px;padding:0;border:0;background:transparent;cursor:pointer";
  grid.append(custom);
  return grid;
}
