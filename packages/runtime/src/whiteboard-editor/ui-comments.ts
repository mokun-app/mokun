/**
 * Comments: a card next to the active pin (type, resolve, delete) and a panel
 * listing every comment with Send-to-Mokun when the host can chat. Comments
 * are part of the spec, so they autosave, undo, and travel with the file.
 */

import { WHITEBOARD_LIMITS, type WhiteboardComment } from "../whiteboard/whiteboard-spec-types.js";
import type { Actions } from "./actions.js";
import { limitField } from "./ui-limits.js";
import { commentTargetLabel, removeComment, updateComment } from "./commands-board.js";
import type { EditorContext } from "./context.js";
import { clear, h } from "./dom.js";
import { commentPoint } from "./overlay-marks.js";
import { commentRow, sendFooter, type CommentRowHandlers } from "./ui-comment-panel.js";
import { iconButton } from "./ui-kit.js";

/**
 * Typing pause after which a comment's text is written to the spec instead of once per keystroke.
 * @provenance design
 */
const COMMENT_TEXT_SAVE_DEBOUNCE_MS = 250;

interface CommentCard {
  id: string;
  node: HTMLDivElement;
  field: HTMLTextAreaElement;
  head: HTMLDivElement;
  foot: HTMLDivElement;
  /** Undo step that added this comment, when the card opened on a just-added one. */
  createdStep: number | undefined;
}

export class CommentsUI {
  private card: CommentCard | undefined;
  private readonly panel = h("div", {
    class: "wb-surface wb-panel",
    style: { right: "14px", top: "66px" }
  });
  private showResolved = false;
  private textTimer = 0;
  private panelSignature = "";
  private readonly rowHandlers: CommentRowHandlers = {
    resolve: (id) => this.resolve(id),
    remove: (id) => this.remove(id)
  };

  constructor(
    private readonly context: EditorContext,
    private readonly actions: Actions
  ) {
    this.panel.style.display = "none";
    context.layers.chrome.append(this.panel);
  }

  private get state() {
    return this.context.store.state;
  }

  private comment(id: string | undefined): WhiteboardComment | undefined {
    return id ? (this.state.spec.comments ?? []).find((item) => item.id === id) : undefined;
  }

  render(): void {
    this.renderCard();
    this.renderPanel();
  }

  // MARK: card

  private renderCard(): void {
    const comment = this.comment(this.state.activeCommentId);
    if (!comment || comment.resolved || this.state.presenting !== undefined) {
      this.closeCard();
      return;
    }
    const card = this.card?.id === comment.id ? this.card : this.openCard(comment);
    const { field, head, foot } = card;
    if (
      document.activeElement !== field &&
      this.context.layers.shadow.activeElement !== field &&
      field.value !== comment.text
    ) {
      field.value = comment.text;
    }
    this.fillCardChrome(comment, head, foot);
    this.position();
  }

  private openCard(comment: WhiteboardComment): CommentCard {
    this.closeCard();
    const field = limitField(
      h("textarea", { attrs: { rows: "3", placeholder: "Add a comment for Mokun…" } }),
      WHITEBOARD_LIMITS.commentChars
    );
    field.value = comment.text;
    field.readOnly = this.state.readOnly;
    field.addEventListener("input", () => this.scheduleText(comment.id, field.value));
    field.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Escape") {
        event.preventDefault();
        this.closeActive();
      }
    });
    const head = h("div", { class: "wb-card-head" });
    const foot = h("div", { class: "wb-card-foot" });
    const node = h("div", { class: "wb-surface wb-card" }, head, field, foot);
    node.addEventListener("pointerdown", (event) => event.stopPropagation());
    const card: CommentCard = {
      id: comment.id,
      node,
      field,
      head,
      foot,
      createdStep: this.actions.takeFreshComment(comment.id)
    };
    this.card = card;
    this.context.layers.chrome.append(node);
    requestAnimationFrame(() => field.focus());
    return card;
  }

  /** Head and foot of the open card: number, author, target, and its actions. */
  private fillCardChrome(
    comment: WhiteboardComment,
    head: HTMLDivElement,
    foot: HTMLDivElement
  ): void {
    clear(head);
    clear(foot);
    const number =
      (this.state.spec.comments ?? [])
        .filter((item) => !item.resolved)
        .findIndex((item) => item.id === comment.id) + 1;
    head.append(
      h("div", {
        class: `wb-row-badge${comment.author === "mokun" ? " is-mokun" : ""}`,
        text: String(number)
      }),
      h(
        "div",
        { class: "wb-row-main" },
        h("div", {
          text: comment.author === "mokun" ? "Mokun" : "Comment",
          style: { fontWeight: "650" }
        }),
        h("div", { class: "wb-row-sub", text: commentTargetLabel(this.state.spec, comment.anchor) })
      ),
      iconButton("check", "Resolve", () => this.resolve(comment.id), { small: true }),
      iconButton("trash", "Delete comment", () => this.remove(comment.id), {
        small: true,
        danger: true
      }),
      iconButton("close", "Close (Esc)", () => this.closeActive(), { small: true })
    );
    const include = h("input", { attrs: { type: "checkbox" } });
    include.checked = !comment.excluded;
    include.addEventListener("change", () =>
      this.actions.commit(
        updateComment(this.state.spec, comment.id, { excluded: !include.checked })
      )
    );
    foot.append(
      this.context.host.canSendToChat
        ? h(
            "label",
            { class: "wb-check" },
            include,
            h("span", { text: comment.sentAt ? "Sent to Mokun" : "Include when sending" })
          )
        : h("span", { class: "wb-hint", text: new Date(comment.createdAt).toLocaleString() }),
      h("button", {
        class: "wb-primary",
        attrs: { type: "button" },
        text: "Done",
        on: { click: () => this.closeActive() }
      })
    );
  }

  position(): void {
    if (!this.card) return;
    const comment = this.comment(this.card.id);
    const point = comment ? commentPoint(this.context, comment.anchor) : undefined;
    if (!point) return;
    const view = this.context.viewportRect();
    const width = 300;
    let left = point.x + 40;
    if (left + width > view.width - 12) left = point.x - width - 12;
    const top = Math.max(
      12,
      Math.min(point.y - 36, view.height - this.card.node.offsetHeight - 12)
    );
    this.card.node.style.left = `${Math.max(12, left)}px`;
    this.card.node.style.top = `${top}px`;
  }

  /** Write what the open card holds without waiting for the typing pause. */
  flush(): void {
    if (this.card) this.flushText(this.card.id, this.card.field.value);
  }

  /** A closed editor writes nothing: its owner flushed before, and the board is gone. */
  dispose(): void {
    window.clearTimeout(this.textTimer);
  }

  private scheduleText(id: string, text: string): void {
    window.clearTimeout(this.textTimer);
    this.textTimer = window.setTimeout(
      () => this.flushText(id, text),
      COMMENT_TEXT_SAVE_DEBOUNCE_MS
    );
  }

  private flushText(id: string, text: string): void {
    window.clearTimeout(this.textTimer);
    const comment = this.comment(id);
    if (!comment || comment.text === text) return;
    this.actions.commit(updateComment(this.state.spec, id, { text }), {
      coalesceKey: `comment:${id}`
    });
  }

  private closeCard(): void {
    this.card?.node.remove();
    this.card = undefined;
  }

  /** Close the card; an empty comment goes away. */
  private closeActive(): void {
    const card = this.card;
    if (card) {
      this.flushText(card.id, card.field.value);
      if (!card.field.value.trim()) this.discard(card.id);
    }
    this.context.store.set({ activeCommentId: undefined }, "selection");
    this.context.layers.root.focus({ preventScroll: true });
  }

  private resolve(id: string): void {
    if (this.card?.id === id) this.flushText(id, this.card.field.value);
    this.actions.commit(updateComment(this.state.spec, id, { resolved: true }));
    this.context.store.set({ activeCommentId: undefined }, "selection");
  }

  private remove(id: string): void {
    this.discard(id);
    this.context.store.set({ activeCommentId: undefined }, "selection");
  }

  /** Remove a comment; one this card just added joins its creation step (no trace in undo). */
  private discard(id: string): void {
    const createdStep = this.card?.id === id ? this.card.createdStep : undefined;
    this.actions.commit(removeComment(this.state.spec, id), { joinSince: createdStep });
  }

  // MARK: panel

  private renderPanel(force = false): void {
    const state = this.state;
    if (!state.panels.comments || state.presenting !== undefined) {
      this.panel.style.display = "none";
      this.panelSignature = "";
      return;
    }
    const signature = JSON.stringify([
      state.spec.comments ?? [],
      state.activeCommentId,
      state.readOnly,
      this.showResolved,
      state.spec.frames.length
    ]);
    if (signature === this.panelSignature && !force) return;
    this.panelSignature = signature;
    this.panel.style.display = "flex";
    clear(this.panel);
    const all = state.spec.comments ?? [];
    const open = all.filter((item) => !item.resolved);
    const resolved = all.filter((item) => item.resolved);
    this.panel.append(
      h(
        "div",
        { class: "wb-panel-head" },
        h("span", { text: "Comments" }),
        h("span", { class: "wb-count", text: String(open.length) }),
        h("span", { style: { flex: "1" } }),
        iconButton("close", "Close", () => this.actions.togglePanel("comments"), { small: true })
      )
    );
    const body = h("div", { class: "wb-panel-body" });
    if (open.length === 0) {
      body.append(
        h("div", {
          class: "wb-hint",
          style: { padding: "18px 10px", textAlign: "center" },
          text: "No open comments. Press C, then click anywhere on the board."
        })
      );
    }
    open.forEach((comment, index) =>
      body.append(commentRow(this.context, this.actions, comment, index + 1, this.rowHandlers))
    );
    if (resolved.length > 0) {
      body.append(
        h("button", {
          class: "wb-text-btn",
          attrs: { type: "button" },
          text: this.showResolved
            ? `Hide resolved (${resolved.length})`
            : `Show resolved (${resolved.length})`,
          on: {
            click: () => {
              this.showResolved = !this.showResolved;
              this.renderPanel(true);
            }
          }
        })
      );
      if (this.showResolved)
        resolved.forEach((comment) =>
          body.append(commentRow(this.context, this.actions, comment, 0, this.rowHandlers))
        );
    }
    this.panel.append(body);
    if (this.context.host.canSendToChat) this.panel.append(sendFooter(this.actions, state.spec));
  }
}
