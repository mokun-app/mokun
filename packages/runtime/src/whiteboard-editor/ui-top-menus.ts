/** The menus of the top bar: workshop tools, and export / import. */

import type { Actions } from "./actions.js";
import { h } from "./dom.js";
import type { EditorStore } from "./state.js";
import { iconButton, type Popovers } from "./ui-kit.js";

/** Timer, voting and present menu. */
export function workshopButton(
  store: EditorStore,
  actions: Actions,
  popovers: Popovers
): HTMLButtonElement {
  const state = store.state;
  const workshop: HTMLButtonElement = iconButton(
    "timer",
    "Workshop: timer, voting, present",
    () => {
      popovers.toggle(
        workshop,
        () =>
          popovers.menu([
            { label: "Present frames", icon: "present", run: () => actions.present(0) },
            "separator",
            ...[1, 3, 5, 10, 15].map((minutes) => ({
              label: `Timer ${minutes} min`,
              icon: "timer",
              run: () => actions.startTimer(minutes)
            })),
            ...(state.timer ? [{ label: "Stop timer", run: () => actions.stopTimer() }] : []),
            "separator",
            {
              label: state.voting ? "End dot voting" : "Start dot voting",
              icon: "vote",
              run: () => actions.toggleVoting()
            },
            ...(state.spec.votes
              ? [{ label: "Clear votes", danger: true, run: () => actions.clearVotes() }]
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
export function exportButton(
  store: EditorStore,
  actions: Actions,
  popovers: Popovers
): HTMLButtonElement {
  const state = store.state;
  const exporter: HTMLButtonElement = iconButton("download", "Export / import", () => {
    popovers.toggle(
      exporter,
      () =>
        popovers.menu([
          {
            label: "PNG — whole board",
            icon: "image",
            run: () => void actions.hooks.exportAs("png")
          },
          {
            label: "PNG — selected frame",
            icon: "frame",
            disabled: !selectedFrameId(store),
            run: () => void actions.hooks.exportAs("png-frame")
          },
          {
            label: "PDF — one frame per page",
            icon: "file",
            run: () => void actions.hooks.exportAs("pdf")
          },
          "separator",
          {
            label: "HTML with editor",
            icon: "download",
            run: () => void actions.hooks.exportAs("html")
          },
          {
            label: "Board data (JSON)",
            icon: "file",
            run: () => void actions.hooks.exportAs("json")
          },
          ...(state.readOnly
            ? []
            : [
                "separator" as const,
                { label: "Import board…", icon: "upload", run: () => pickImport(actions) }
              ])
        ]),
      "below"
    );
  });
  return exporter;
}

function pickImport(actions: Actions): void {
  const input = h("input", {
    attrs: { type: "file", accept: ".json,.html,.htm,application/json,text/html" }
  });
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file) void actions.hooks.importFile(file);
  });
  input.click();
}

export function selectedFrameId(store: EditorStore): string | undefined {
  const state = store.state;
  const id = state.selection[0];
  if (id && state.spec.frames.some((frame) => frame.id === id)) return id;
  return state.spec.frames.find((frame) =>
    frame.elements.some((element) => state.selection.includes(element.id))
  )?.id;
}
