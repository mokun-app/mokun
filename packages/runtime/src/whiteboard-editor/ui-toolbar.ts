/**
 * Floating toolbars: tool rail (left), history (bottom-left), zoom + panels
 * (bottom-right), and the top bar — save state, comments, workshop tools,
 * export. Rebuilt on state changes; they hold no text inputs.
 */

import { WHITEBOARD_SHAPE_LABELS, WHITEBOARD_SHAPES } from "../whiteboard/whiteboard-shapes.js";
import type { Actions } from "./actions.js";
import { sendableComments } from "./commands-board.js";
import type { EditorContext } from "./context.js";
import { clear, h } from "./dom.js";
import type { EditorStore, PenMode, Tool } from "./state.js";
import { shapeIcon } from "./icons.js";
import { iconButton, palette, separator, type Popovers } from "./ui-kit.js";

const TOOLS: Array<{ tool: Tool; icon: string; label: string; key: string }> = [
  { tool: "select", icon: "select", label: "Select", key: "V" },
  { tool: "pan", icon: "hand", label: "Hand", key: "H" }
];
const CREATE: Array<{ tool: Tool; icon: string; label: string; key: string }> = [
  { tool: "sticky", icon: "sticky", label: "Sticky note", key: "N" },
  { tool: "text", icon: "text", label: "Text", key: "T" },
  { tool: "shape", icon: "shapes", label: "Shapes", key: "R · O · S · D · L" },
  { tool: "draw", icon: "pen", label: "Pen", key: "P" },
  { tool: "connector", icon: "connector", label: "Arrow", key: "A" },
  { tool: "frame", icon: "frame", label: "Frame", key: "F" }
];

const MORE: Array<{ tool: Tool; icon: string; label: string; key?: string }> = [
  { tool: "card", icon: "card", label: "Card" },
  { tool: "table", icon: "table", label: "Table" },
  { tool: "mindmap", icon: "mindmap", label: "Mind map", key: "M" },
  { tool: "emoji", icon: "smile", label: "Stickers" }
];

const PEN_ICONS: Record<PenMode, string> = {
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

export class Toolbars {
  private readonly rail = h("div", { class: "wb-surface wb-rail wb-edit-only" });
  private readonly history = h("div", {
    class: "wb-surface wb-bar wb-edit-only",
    style: { left: "14px", bottom: "14px" }
  });
  private readonly zoomBar = h("div", {
    class: "wb-surface wb-bar",
    style: { right: "14px", bottom: "14px" }
  });
  private readonly top = h("div", {
    style: {
      position: "absolute",
      right: "14px",
      top: "14px",
      display: "flex",
      gap: "10px",
      alignItems: "center",
      pointerEvents: "none"
    }
  });
  private zoomLabel: HTMLButtonElement | undefined;
  /** Last-rendered inputs per section: a section rebuilds only when they change,
   *  so a button is never swapped out between mousedown and click. */
  private readonly signatures = new Map<string, string>();

  private changed(section: string, signature: unknown): boolean {
    const key = JSON.stringify(signature);
    if (this.signatures.get(section) === key) return false;
    this.signatures.set(section, key);
    return true;
  }

  constructor(
    private readonly context: EditorContext,
    private readonly actions: Actions,
    private readonly popovers: Popovers
  ) {
    context.layers.chrome.append(this.rail, this.history, this.zoomBar, this.top);
  }

  private get store(): EditorStore {
    return this.context.store;
  }

  render(): void {
    this.renderRail();
    this.renderHistory();
    this.renderZoom();
    this.renderTop();
  }

  updateCamera(): void {
    if (this.zoomLabel)
      this.zoomLabel.textContent = `${Math.round(this.store.state.camera.zoom * 100)}%`;
  }

  private renderRail(): void {
    const state = this.store.state;
    if (
      !this.changed("rail", [
        state.tool,
        state.shape,
        state.stickyColor,
        state.voting,
        state.penMode,
        state.emoji
      ])
    )
      return;
    clear(this.rail);
    const add = (entry: { tool: Tool; icon: string; label: string; key: string }) => {
      const active = state.tool === entry.tool && !state.voting;
      const icon =
        entry.tool === "shape"
          ? shapeIcon(state.shape)
          : entry.tool === "draw"
            ? PEN_ICONS[state.penMode]
            : entry.icon;
      const button = iconButton(
        icon,
        `${entry.label} (${entry.key})`,
        () => {
          if (entry.tool === "shape")
            this.popovers.toggle(button, () => this.shapePicker(), "right");
          else if (entry.tool === "sticky" && state.tool === "sticky")
            this.popovers.toggle(button, () => this.stickyPicker(), "right");
          else if (entry.tool === "draw" && state.tool === "draw")
            this.popovers.toggle(button, () => this.penPicker(), "right");
          else this.actions.setTool(entry.tool);
        },
        { active }
      );
      if (entry.tool === "sticky") {
        const chip = h("span", {
          style: {
            position: "absolute",
            right: "5px",
            bottom: "5px",
            width: "8px",
            height: "8px",
            borderRadius: "2px",
            background: state.stickyColor,
            border: "1px solid rgba(0,0,0,.2)"
          }
        });
        button.append(chip);
      }
      this.rail.append(button);
    };
    TOOLS.forEach(add);
    this.rail.append(separator());
    CREATE.forEach(add);
    // Card, table, mind map, and stickers live one click deeper (Miro's "more").
    const more = MORE.find((entry) => entry.tool === state.tool);
    const moreButton: HTMLButtonElement = iconButton(
      more?.icon ?? "apps",
      more ? more.label : "More tools",
      () =>
        this.popovers.toggle(
          moreButton,
          () =>
            this.popovers.menu([
              ...MORE.map((entry) => ({
                label: entry.label,
                icon: entry.icon,
                ...(entry.key ? { shortcut: entry.key } : {}),
                run: () =>
                  entry.tool === "emoji"
                    ? this.popovers.toggle(moreButton, () => this.emojiPicker(), "right")
                    : this.actions.setTool(entry.tool)
              }))
            ]),
          "right"
        ),
      { active: more !== undefined && !state.voting }
    );
    this.rail.append(moreButton);
    this.rail.append(separator());
    add({ tool: "comment", icon: "comment", label: "Comment", key: "C" });
  }

  /** Pen, highlighter, or eraser — and the ink color. */
  private penPicker(): HTMLElement {
    const state = this.store.state;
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
            this.popovers.close();
            this.actions.board.setPenMode(mode);
          },
          { active: state.penMode === mode }
        )
      );
    }
    pop.append(
      modes,
      palette(state.penColor, (hex) => {
        this.popovers.close();
        this.store.set({
          penColor: hex,
          tool: "draw",
          ...(state.penMode === "eraser" ? { penMode: "pen" as const } : {})
        });
      })
    );
    return pop;
  }

  /** Emoji stickers: pick one, then click the board to place it. */
  private emojiPicker(): HTMLElement {
    const pop = h("div", { class: "wb-surface wb-pop wb-emoji-grid is-wide" });
    for (const emoji of STICKERS) {
      pop.append(
        h("button", {
          class: `wb-emoji${this.store.state.emoji === emoji ? " is-active" : ""}`,
          text: emoji,
          attrs: { type: "button" },
          on: {
            click: (event) => {
              event.stopPropagation();
              this.popovers.close();
              this.store.set({ emoji, tool: "emoji", selection: [] }, "selection");
            }
          }
        })
      );
    }
    return pop;
  }

  private shapePicker(): HTMLElement {
    const pop = h("div", { class: "wb-surface wb-pop wb-shape-grid" });
    for (const shape of WHITEBOARD_SHAPES) {
      pop.append(
        iconButton(
          shapeIcon(shape),
          WHITEBOARD_SHAPE_LABELS[shape],
          () => {
            this.popovers.close();
            this.actions.setTool("shape", shape);
          },
          { active: this.store.state.tool === "shape" && this.store.state.shape === shape }
        )
      );
    }
    return pop;
  }

  private stickyPicker(): HTMLElement {
    const pop = h("div", { class: "wb-surface wb-pop" });
    pop.append(
      palette(this.store.state.stickyColor, (hex) => {
        this.popovers.close();
        this.store.set({ stickyColor: hex, tool: "sticky" });
      })
    );
    return pop;
  }

  private renderHistory(): void {
    if (!this.changed("history", [this.store.canUndo, this.store.canRedo])) return;
    clear(this.history);
    this.history.append(
      iconButton("undo", "Undo (⌘Z)", () => this.actions.undo(), { disabled: !this.store.canUndo }),
      iconButton("redo", "Redo (⇧⌘Z)", () => this.actions.redo(), { disabled: !this.store.canRedo })
    );
  }

  private renderZoom(): void {
    const state = this.store.state;
    if (!this.changed("zoom", [state.panels.minimap, state.panels.frames, state.gridSnap])) return;
    // Stronger dots while the grid snaps, so the mode is visible on the board.
    this.context.layers.viewport.classList.toggle("is-grid", state.gridSnap);
    clear(this.zoomBar);
    this.zoomLabel = h("button", {
      class: "wb-text-btn",
      title: "Zoom",
      attrs: { type: "button" },
      text: `${Math.round(state.camera.zoom * 100)}%`,
      style: { minWidth: "60px" },
      on: {
        click: (event) => {
          event.stopPropagation();
          this.popovers.toggle(
            this.zoomLabel!,
            () =>
              this.popovers.menu([
                ...[0.5, 1, 1.5, 2].map((zoom) => ({
                  label: `${zoom * 100}%`,
                  run: () => this.actions.zoomTo(zoom)
                })),
                "separator",
                { label: "Zoom to fit", shortcut: "⇧1", run: () => this.actions.zoomToFit() },
                {
                  label: "Zoom to selection",
                  shortcut: "⇧2",
                  run: () => this.actions.zoomToSelection()
                }
              ]),
            "above"
          );
        }
      }
    });
    this.zoomBar.append(
      iconButton("minus", "Zoom out (⌘−)", () => this.actions.zoomBy(1 / 1.25)),
      this.zoomLabel,
      iconButton("plus", "Zoom in (⌘+)", () => this.actions.zoomBy(1.25)),
      separator(),
      iconButton("fit", "Zoom to fit (⇧1)", () => this.actions.zoomToFit()),
      iconButton("grid", "Snap to grid (⌘')", () => this.actions.toggleGrid(), {
        active: state.gridSnap
      }),
      iconButton("map", "Minimap", () => this.actions.togglePanel("minimap"), {
        active: state.panels.minimap
      }),
      iconButton("sidebar", "Frames", () => this.actions.togglePanel("frames"), {
        active: state.panels.frames
      })
    );
  }

  /** The save state and the host's toolbar actions. */
  private statusPill(): HTMLDivElement {
    const state = this.store.state;
    const host = this.context.host;
    const status = h("div", { class: "wb-surface wb-status" });
    status.style.position = "relative";
    const dotClass =
      state.saveStatus === "error" ? " is-error" : state.saveStatus === "saved" ? "" : " is-dirty";
    const label = state.readOnly
      ? "View only"
      : state.saveStatus === "saving"
        ? "Saving…"
        : state.saveStatus === "dirty"
          ? "Unsaved"
          : state.saveStatus === "error"
            ? (state.saveMessage ?? "Not saved")
            : host.savedLabel;
    status.append(h("span", { class: `wb-dot${dotClass}` }), h("span", { text: label }));
    for (const action of host.toolbarActions?.() ?? []) {
      status.append(
        iconButton(
          action.icon,
          action.label,
          () => {
            void Promise.resolve(action.run()).then(() => this.renderTop(true));
          },
          { small: true }
        )
      );
    }
    return status;
  }

  /** Timer, voting and present menu. */
  private workshopButton(): HTMLButtonElement {
    const state = this.store.state;
    const workshop: HTMLButtonElement = iconButton(
      "timer",
      "Workshop: timer, voting, present",
      () => {
        this.popovers.toggle(
          workshop,
          () =>
            this.popovers.menu([
              { label: "Present frames", icon: "present", run: () => this.actions.present(0) },
              "separator",
              ...[1, 3, 5, 10, 15].map((minutes) => ({
                label: `Timer ${minutes} min`,
                icon: "timer",
                run: () => this.actions.startTimer(minutes)
              })),
              ...(state.timer
                ? [{ label: "Stop timer", run: () => this.actions.stopTimer() }]
                : []),
              "separator",
              {
                label: state.voting ? "End dot voting" : "Start dot voting",
                icon: "vote",
                run: () => this.actions.toggleVoting()
              },
              ...(state.spec.votes
                ? [{ label: "Clear votes", danger: true, run: () => this.actions.clearVotes() }]
                : [])
            ]),
          "below"
        );
      },
      { active: state.voting || state.timer !== undefined }
    );
    return workshop;
  }

  /** Export and import menu. */
  private exportButton(): HTMLButtonElement {
    const state = this.store.state;
    const exporter: HTMLButtonElement = iconButton("download", "Export / import", () => {
      this.popovers.toggle(
        exporter,
        () =>
          this.popovers.menu([
            {
              label: "PNG — whole board",
              icon: "image",
              run: () => void this.actions.hooks.exportAs("png")
            },
            {
              label: "PNG — selected frame",
              icon: "frame",
              disabled: !this.selectedFrameId(),
              run: () => void this.actions.hooks.exportAs("png-frame")
            },
            {
              label: "PDF — one frame per page",
              icon: "file",
              run: () => void this.actions.hooks.exportAs("pdf")
            },
            "separator",
            {
              label: "HTML with editor",
              icon: "download",
              run: () => void this.actions.hooks.exportAs("html")
            },
            {
              label: "Board data (JSON)",
              icon: "file",
              run: () => void this.actions.hooks.exportAs("json")
            },
            ...(state.readOnly
              ? []
              : [
                  "separator" as const,
                  { label: "Import board…", icon: "upload", run: () => this.pickImport() }
                ])
          ]),
        "below"
      );
    });
    return exporter;
  }

  private renderTop(force = false): void {
    const state = this.store.state;
    const host = this.context.host;
    const signature = [
      state.readOnly,
      state.saveStatus,
      state.saveMessage,
      host.savedLabel,
      (host.toolbarActions?.() ?? []).map((action) => action.label),
      (state.spec.comments ?? []).filter((comment) => !comment.resolved).length,
      sendableComments(state.spec).length,
      state.panels.comments,
      state.voting,
      state.timer !== undefined,
      Boolean(state.spec.votes),
      this.selectedFrameId() !== undefined
    ];
    if (!this.changed("top", signature) && !force) return;
    clear(this.top);
    const status = this.statusPill();
    this.top.append(status);

    const bar = h("div", { class: "wb-surface wb-bar" });
    bar.style.position = "relative";
    const open = (state.spec.comments ?? []).filter((comment) => !comment.resolved).length;
    bar.append(
      iconButton("comment", "Comments", () => this.actions.togglePanel("comments"), {
        active: state.panels.comments,
        badge: open
      })
    );
    const workshop = this.workshopButton();
    const exporter = this.exportButton();
    bar.append(workshop, exporter);
    if (host.canSendToChat && sendableComments(state.spec).length > 0) {
      bar.append(
        separator(),
        h("button", {
          class: "wb-primary",
          attrs: { type: "button" },
          text: `Send ${sendableComments(state.spec).length} to Mokun`,
          on: {
            click: (event) => {
              event.stopPropagation();
              void this.actions.sendComments();
            }
          }
        })
      );
    }
    this.top.append(bar);
  }

  private selectedFrameId(): string | undefined {
    const state = this.store.state;
    const id = state.selection[0];
    if (id && state.spec.frames.some((frame) => frame.id === id)) return id;
    return state.spec.frames.find((frame) =>
      frame.elements.some((element) => state.selection.includes(element.id))
    )?.id;
  }

  private pickImport(): void {
    const input = h("input", {
      attrs: { type: "file", accept: ".json,.html,.htm,application/json,text/html" }
    });
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (file) void this.actions.hooks.importFile(file);
    });
    input.click();
  }
}
