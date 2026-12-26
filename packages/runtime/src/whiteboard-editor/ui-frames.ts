/**
 * Frames panel: every frame with name, visibility, presenter notes, bound
 * tweaks, order, duplicate, and delete. It holds text inputs, so it does not
 * rebuild while one of them has focus (it catches up on blur).
 */

import {
  WHITEBOARD_LIMITS,
  type WhiteboardFrame,
  type WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import type { Actions } from "./actions.js";
import { limitField } from "./ui-limits.js";
import { deleteItems, duplicateItems } from "./commands.js";
import { insertItem } from "./commands-insert.js";
import { addTweak, moveFrameInOrder, patchFrame, setTweak } from "./commands-board.js";
import type { EditorContext } from "./context.js";
import { clear, h } from "./dom.js";
import { type MenuItem, iconButton, type Popovers } from "./ui-kit.js";

export class FramesPanel {
  private readonly panel = h("div", {
    class: "wb-surface wb-panel",
    style: { right: "14px", bottom: "70px" }
  });
  private pending = false;
  private signature = "";

  constructor(
    private readonly context: EditorContext,
    private readonly actions: Actions,
    private readonly popovers: Popovers
  ) {
    this.panel.style.display = "none";
    this.panel.style.maxHeight = "calc(100% - 150px)";
    this.panel.addEventListener("focusout", () => {
      if (this.pending) requestAnimationFrame(() => this.render());
    });
    context.layers.chrome.append(this.panel);
  }

  private hasFocus(): boolean {
    const active = this.context.layers.shadow.activeElement;
    return (
      active !== null &&
      this.panel.contains(active) &&
      (active.tagName === "INPUT" || active.tagName === "TEXTAREA")
    );
  }

  render(): void {
    const state = this.context.store.state;
    if (!state.panels.frames || state.presenting !== undefined) {
      this.panel.style.display = "none";
      this.signature = "";
      return;
    }
    this.panel.style.display = "flex";
    if (this.hasFocus()) {
      this.pending = true;
      return;
    }
    const signature = JSON.stringify([
      state.spec.frames.map((frame) => [
        frame.id,
        frame.name,
        frame.hidden,
        frame.notes,
        frame.tweakIds,
        frame.elements.length
      ]),
      state.spec.tweaks,
      state.selection.filter((id) => state.spec.frames.some((frame) => frame.id === id)),
      state.readOnly
    ]);
    if (signature === this.signature && !this.pending) return;
    this.signature = signature;
    this.pending = false;
    clear(this.panel);
    this.panel.append(
      h(
        "div",
        { class: "wb-panel-head" },
        h("span", { text: "Frames" }),
        h("span", { class: "wb-count", text: String(state.spec.frames.length) }),
        h("span", { style: { flex: "1" } }),
        ...(state.readOnly
          ? []
          : [iconButton("plus", "Add frame", () => this.addFrame(), { small: true })]),
        iconButton("close", "Close", () => this.actions.togglePanel("frames"), { small: true })
      )
    );
    const body = h("div", { class: "wb-panel-body" });
    state.spec.frames.forEach((frame, index) => body.append(this.card(frame, index)));
    if (state.spec.frames.length === 0)
      body.append(
        h("div", { class: "wb-hint", text: "No frames yet.", style: { padding: "12px" } })
      );
    this.panel.append(body);
  }

  private addFrame(): void {
    const spec = this.context.store.state.spec;
    const lowest = spec.frames.reduce(
      (bottom, frame) => Math.max(bottom, frame.box.y + frame.box.height),
      0
    );
    const result = insertItem(spec, { kind: "frame", at: { x: 40, y: lowest + 80 } });
    this.actions.commit(result.spec, { selection: [result.id] });
    this.actions.focusFrame(result.id);
  }

  /** The "more" menu of one frame card. */
  private menuItems(frame: WhiteboardFrame, index: number): Array<MenuItem | "separator"> {
    return [
      {
        label: "Duplicate",
        icon: "duplicate",
        run: () => {
          const result = duplicateItems(this.context.store.state.spec, [frame.id]);
          this.actions.commit(result.spec, { selection: result.ids });
        }
      },
      {
        label: "Move up",
        disabled: index === 0,
        run: () =>
          this.actions.commit(moveFrameInOrder(this.context.store.state.spec, frame.id, -1))
      },
      {
        label: "Move down",
        disabled: index === this.context.store.state.spec.frames.length - 1,
        run: () => this.actions.commit(moveFrameInOrder(this.context.store.state.spec, frame.id, 1))
      },
      {
        label: "Add color tweak",
        icon: "sliders",
        run: () => this.actions.commit(addTweak(this.context.store.state.spec, frame.id, "color"))
      },
      {
        label: "Add text-size tweak",
        icon: "sliders",
        run: () => this.actions.commit(addTweak(this.context.store.state.spec, frame.id, "number"))
      },
      "separator",
      {
        label: "Delete frame",
        icon: "trash",
        danger: true,
        run: () =>
          this.actions.commit(deleteItems(this.context.store.state.spec, [frame.id]), {
            selection: []
          })
      }
    ];
  }

  /** A label with the colour or number control of one tweak. */
  private tweakRow(tweak: WhiteboardSpec["tweaks"][number], readOnly: boolean): HTMLElement {
    const input =
      tweak.kind === "color"
        ? h("input", { attrs: { type: "color", value: String(tweak.value) } })
        : h("input", {
            attrs: {
              type: "range",
              min: String(tweak.min ?? 0),
              max: String(tweak.max ?? 100),
              value: String(tweak.value)
            }
          });
    input.disabled = readOnly;
    input.addEventListener("input", () =>
      this.actions.commit(
        setTweak(
          this.context.store.state.spec,
          tweak.id,
          tweak.kind === "color" ? input.value : Number(input.value)
        ),
        { coalesceKey: `tweak:${tweak.id}` }
      )
    );
    return h(
      "label",
      { class: "wb-check", style: { justifyContent: "space-between" } },
      h("span", { text: tweak.label }),
      input
    );
  }

  private card(frame: WhiteboardFrame, index: number): HTMLDivElement {
    const state = this.context.store.state;
    const readOnly = state.readOnly;
    const spec = state.spec;
    const name = h("input", { attrs: { value: frame.name, "aria-label": "Frame name" } });
    limitField(name, WHITEBOARD_LIMITS.frameNameChars);
    name.readOnly = readOnly;
    name.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") name.blur();
    });
    name.addEventListener("change", () =>
      this.actions.commit(patchFrame(this.context.store.state.spec, frame.id, { name: name.value }))
    );
    const more: HTMLButtonElement = iconButton(
      "more",
      "More",
      () => {
        this.popovers.toggle(more, () => this.popovers.menu(this.menuItems(frame, index)), "left");
      },
      { small: true }
    );
    const title = h(
      "div",
      { class: "wb-frame-title" },
      name,
      iconButton("focus", "Zoom to frame", () => this.actions.focusFrame(frame.id), {
        small: true
      }),
      ...(readOnly
        ? []
        : [
            iconButton(
              frame.hidden ? "eyeOff" : "eye",
              frame.hidden ? "Show frame" : "Hide frame",
              () =>
                this.actions.commit(
                  patchFrame(this.context.store.state.spec, frame.id, { hidden: !frame.hidden })
                ),
              { small: true }
            ),
            more
          ])
    );
    const card = h(
      "div",
      { class: `wb-frame-card${state.selection.includes(frame.id) ? " is-active" : ""}` },
      title,
      h("div", {
        class: "wb-hint",
        text: `${frame.elements.length} item${frame.elements.length === 1 ? "" : "s"}${frame.hidden ? " · hidden" : ""}`
      })
    );
    for (const tweakId of frame.tweakIds) {
      const tweak = spec.tweaks.find((item) => item.id === tweakId);
      if (tweak) card.append(this.tweakRow(tweak, readOnly));
    }
    const notes = h("textarea", {
      class: "wb-field",
      attrs: { rows: "2", placeholder: "Presenter notes (not on the board)" }
    });
    limitField(notes, WHITEBOARD_LIMITS.notesChars);
    notes.value = frame.notes ?? "";
    notes.readOnly = readOnly;
    notes.style.minHeight = "44px";
    notes.addEventListener("keydown", (event) => event.stopPropagation());
    notes.addEventListener("change", () =>
      this.actions.commit(
        patchFrame(this.context.store.state.spec, frame.id, { notes: notes.value })
      )
    );
    card.append(notes);
    return card;
  }
}
