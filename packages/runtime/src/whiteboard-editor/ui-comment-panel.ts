/** Rows and footer of the comment panel: one row per comment, and Send-to-Mokun. */

import type { WhiteboardComment, WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { Actions } from "./actions.js";
import { commentTargetLabel, sendableComments, updateComment } from "./commands-board.js";
import type { EditorContext } from "./context.js";
import { h, svg } from "./dom.js";
import { iconMarkup } from "./icons.js";
import { commentPoint } from "./overlay-marks.js";
import { iconButton } from "./ui-kit.js";

export interface CommentRowHandlers {
  resolve(id: string): void;
  remove(id: string): void;
}

export function commentRow(
  context: EditorContext,
  actions: Actions,
  comment: WhiteboardComment,
  number: number,
  handlers: CommentRowHandlers
): HTMLDivElement {
  const state = context.store.state;
  const row = h("div", {
    class: `wb-row${comment.id === state.activeCommentId ? " is-active" : ""}`,
    on: {
      click: () => {
        if (comment.resolved) return;
        context.store.set({ activeCommentId: comment.id }, "selection");
        const point = commentPoint(context, comment.anchor);
        const view = context.viewportRect();
        if (
          point &&
          (point.x < 80 || point.y < 80 || point.x > view.width - 80 || point.y > view.height - 80)
        ) {
          const camera = state.camera;
          context.animateCamera({
            ...camera,
            x: camera.x + view.width / 2 - point.x,
            y: camera.y + view.height / 2 - point.y
          });
        }
      }
    }
  });
  const badgeClass =
    comment.author === "mokun"
      ? " is-mokun"
      : comment.sentAt || comment.excluded || comment.resolved
        ? " is-muted"
        : "";
  row.append(
    h("div", {
      class: `wb-row-badge${badgeClass}`,
      text: comment.resolved ? "✓" : String(number)
    }),
    h(
      "div",
      { class: "wb-row-main" },
      h("div", {
        class: "wb-row-sub",
        text: `${comment.author === "mokun" ? "Mokun · " : ""}${commentTargetLabel(state.spec, comment.anchor)}${comment.sentAt ? " · sent" : ""}`
      }),
      h("div", {
        class: `wb-row-text${comment.text ? "" : " is-empty"}`,
        text: comment.text || "Empty comment"
      })
    )
  );
  if (!state.readOnly) {
    row.append(
      comment.resolved
        ? iconButton(
            "undo",
            "Reopen",
            () => actions.commit(updateComment(state.spec, comment.id, { resolved: false })),
            { small: true }
          )
        : iconButton("check", "Resolve", () => handlers.resolve(comment.id), { small: true })
    );
    row.append(
      iconButton("trash", "Delete", () => handlers.remove(comment.id), {
        small: true,
        danger: true
      })
    );
  }
  return row;
}

export function sendFooter(actions: Actions, spec: WhiteboardSpec): HTMLDivElement {
  const count = sendableComments(spec).length;
  const send = h(
    "button",
    {
      class: "wb-primary",
      attrs: { type: "button" },
      on: { click: () => void actions.sendComments() }
    },
    svg(iconMarkup("send", 16)),
    h("span", {
      text: count === 1 ? "Send 1 comment to Mokun" : `Send ${count} comments to Mokun`
    })
  );
  send.disabled = count === 0;
  send.style.justifyContent = "center";
  return h(
    "div",
    { class: "wb-panel-foot" },
    send,
    h("div", { class: "wb-hint", text: "Mokun applies them on the board and resolves them." })
  );
}
