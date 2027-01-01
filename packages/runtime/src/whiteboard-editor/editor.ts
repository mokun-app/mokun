/**
 * `mountWhiteboardEditor` — the one editor every host mounts (Mac webview,
 * Tauri, standalone file). It owns a shadow root so host CSS and editor CSS
 * never mix, and renders the board from the normalized spec only.
 */

import { WHITEBOARD_BOARD_CSS } from "../whiteboard/whiteboard-render.js";
import { boardBounds } from "../whiteboard/whiteboard-bounds.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { Actions } from "./actions.js";
import { BoardView } from "./board-view.js";
import { Clipboard } from "./clipboard.js";
import { EditorContext, type EditorLayers } from "./context.js";
import { h } from "./dom.js";
import { Exporter } from "./export.js";
import type { EditorTheme, WhiteboardHost } from "./host.js";
import { watchFieldLimits } from "./ui-limits.js";
import { installKeyboard } from "./keyboard.js";
import { OverlayView, type OverlayCallbacks } from "./overlay.js";
import { Persistence } from "./persistence.js";
import { PointerController } from "./pointer.js";
import { EditorStore, initialState, type Change } from "./state.js";
import { EDITOR_CSS } from "./styles.js";
import { TextEditor } from "./text-editor.js";
import { SearchBar } from "./ui-search.js";
import { CommentsUI } from "./ui-comments.js";
import { FramesPanel } from "./ui-frames.js";
import { Popovers } from "./ui-kit.js";
import { installContextMenu } from "./ui-context-menu.js";
import { SelectionBar } from "./ui-selection.js";
import { Toolbars } from "./ui-toolbar.js";
import { WorkshopUI } from "./ui-workshop.js";

export interface MountOptions {
  spec: WhiteboardSpec;
  revision?: string | undefined;
  host: WhiteboardHost;
  readOnly?: boolean;
  theme?: EditorTheme;
}

export interface WhiteboardEditorHandle {
  getSpec(): WhiteboardSpec;
  saveNow(): Promise<void>;
  /**
   * Call before taking the editor down: commits what an open field holds and
   * resolves once the host has answered for every unsaved change (at once when
   * there is none, or the editor is gone).
   */
  flush(): Promise<void>;
  /** Tell the editor the saved board may have changed (pulls via host.load). */
  pull(): Promise<void>;
  focus(): void;
  destroy(): void;
}

function accentVariables(root: HTMLElement, accent: string | undefined): void {
  if (!accent || !/^#[0-9a-f]{6}$/i.test(accent)) return;
  const r = parseInt(accent.slice(1, 3), 16);
  const g = parseInt(accent.slice(3, 5), 16);
  const b = parseInt(accent.slice(5, 7), 16);
  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-soft", `rgba(${r},${g},${b},.14)`);
  root.style.setProperty("--accent-ring", `rgba(${r},${g},${b},.3)`);
}

/** Hand every open field's input to the board. */
function commitOpenFields(layers: EditorLayers, text: TextEditor, comments: CommentsUI): void {
  const focused = layers.shadow.activeElement;
  // A field that only reports on `change` does so when it loses focus.
  if (focused instanceof HTMLElement && focused !== layers.root) focused.blur();
  text.commit();
  comments.flush();
}

/** The shadow DOM of one editor: board, overlay and chrome layers, colour scheme and accent. */
function buildEditorShell(
  container: HTMLElement,
  options: MountOptions,
  signal: AbortSignal
): EditorLayers {
  const shadow = container.shadowRoot ?? container.attachShadow({ mode: "open" });
  shadow.replaceChildren();
  const style = document.createElement("style");
  style.textContent = EDITOR_CSS + WHITEBOARD_BOARD_CSS;
  const viewport = h("div", { class: "wb-viewport" });
  const board = h("div", { class: "wb-board", attrs: { "data-mokun-board": "" } });
  viewport.append(board);
  const overlay = h("div", { class: "wb-overlay" });
  const chrome = h("div", {
    class: "wb-chrome",
    style: { position: "absolute", inset: "0", pointerEvents: "none" }
  });
  const root = h(
    "div",
    { class: "wb", attrs: { tabindex: "0", role: "application", "aria-label": "Whiteboard" } },
    viewport,
    overlay,
    chrome
  );
  shadow.append(style, root);

  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  const applyScheme = () =>
    root.setAttribute("data-scheme", options.theme?.scheme ?? (media?.matches ? "dark" : "light"));
  applyScheme();
  media?.addEventListener?.("change", applyScheme, { signal: signal });
  accentVariables(root, options.theme?.accent);
  if (options.readOnly) root.setAttribute("data-readonly", "");

  return { shadow, root, viewport, board, overlay, chrome };
}

/** The overlay's pointer-handle callbacks, bound to the pointer controller once it exists. */
function overlayCallbacks(
  store: EditorStore,
  actions: Actions,
  late: { pointer?: PointerController }
): OverlayCallbacks {
  return {
    onHandleDown: (handle, event) => late.pointer?.startResize(handle, event),
    onLinkDotDown: (side, event) => late.pointer?.startLink(side, event),
    onLinkDotHover: (side) => late.pointer?.previewQuick(side),
    onConnectorEndDown: (end, event) => late.pointer?.startRewire(end, event),
    onRotateDown: (event) => late.pointer?.startRotate(event),
    onBendDown: (index, insert, event) => late.pointer?.startBend(index, insert, event),
    onBendRemove: (index) => late.pointer?.removeBend(index),
    onReactionDown: (id, emoji, event) => {
      event.stopPropagation();
      event.preventDefault();
      actions.board.reactOn(id, emoji, event.altKey ? -1 : 1);
    },
    onPinDown: (id, event) => {
      event.stopPropagation();
      event.preventDefault();
      store.set(
        { activeCommentId: store.state.activeCommentId === id ? undefined : id },
        "selection"
      );
    }
  };
}

/** What the action layer calls back into: editing, export, clipboard, save, search, links. */
function actionHooks(
  parts: {
    text: TextEditor;
    exporter: Exporter;
    clipboard: Clipboard;
    persistence: Persistence;
    search: SearchBar;
  },
  openLink: () => void
): Actions["hooks"] {
  const { text, exporter, clipboard, persistence, search } = parts;
  return {
    editText: (id, editOptions) => text.open(id, editOptions),
    commitEditing: () => text.commit(),
    exportAs: (format) => exporter.export(format),
    importFile: (file) => exporter.import(file),
    copy: () => clipboard.copy(),
    cut: () => clipboard.cut(),
    pasteFromMemory: () => clipboard.pasteFromMemory(),
    saveNow: () => persistence.saveNow(),
    openSearch: () => search.open(),
    markEditing: (mark) => text.applyMark(mark),
    openLink,
    linkEditing: (href) => text.applyLink(href)
  };
}

interface ChromePanels {
  toolbars: Toolbars;
  selectionBar: SelectionBar;
  comments: CommentsUI;
  frames: FramesPanel;
  workshop: WorkshopUI;
}

function renderPanels(panels: ChromePanels, pointer: PointerController): void {
  panels.toolbars.render();
  panels.selectionBar.render();
  panels.comments.render();
  panels.frames.render();
  panels.workshop.render();
  pointer.syncCursor();
}

/** Redraw what one kind of store change touches. */
function applyChange(
  change: Change,
  surfaces: {
    store: EditorStore;
    view: BoardView;
    overlayView: OverlayView;
    search: SearchBar;
    popovers: Popovers;
    text: TextEditor;
    panels: ChromePanels;
    renderChrome: () => void;
  }
): void {
  const { store, view, overlayView, search, popovers, text, panels, renderChrome } = surfaces;
  switch (change) {
    case "spec":
      view.render(store.state.spec);
      search.refresh();
      overlayView.draw();
      renderChrome();
      text.position();
      break;
    case "camera":
      view.applyCamera(store.state.camera);
      overlayView.draw();
      panels.selectionBar.position();
      panels.comments.position();
      text.position();
      panels.toolbars.updateCamera();
      panels.workshop.renderMinimap();
      break;
    case "selection":
    case "ui":
      if (popovers.isOpen && change === "selection") popovers.close();
      overlayView.draw();
      renderChrome();
      break;
  }
}

/** The first fit waits for a laid-out viewport: fitting a 0×0 host clamps to the minimum zoom. */
function viewportFitter(
  context: EditorContext,
  store: EditorStore,
  overlayView: OverlayView
): () => void {
  let fitted = false;
  return () => {
    if (fitted) return;
    const rect = context.viewportRect();
    if (rect.width < 2 || rect.height < 2) return;
    fitted = true;
    const bounds = boardBounds(store.state.spec);
    if (bounds) context.fit({ ...bounds, y: bounds.y - 28, height: bounds.height + 28 }, 1, false);
    overlayView.draw();
  };
}

/** Follow the viewport's size where the host can report it. */
function observeViewport(viewport: Element, onResize: () => void): ResizeObserver | undefined {
  if (typeof ResizeObserver === "undefined") return undefined;
  const observer = new ResizeObserver(onResize);
  observer.observe(viewport);
  return observer;
}

/** The in-place editor, with its mind-map and link keys bound to the board. */
function createTextEditor(
  context: EditorContext,
  view: BoardView,
  actions: Actions,
  linkKey: () => void
): TextEditor {
  return new TextEditor(context, view, {
    mindKey: (id, key) => {
      if (key === "child") actions.board.mindChild(id);
      else actions.board.mindSibling(id);
    },
    linkKey
  });
}

export function mountWhiteboardEditor(
  container: HTMLElement,
  options: MountOptions
): WhiteboardEditorHandle {
  // Listeners on shared targets (window, document, media queries) end with the editor.
  const lifetime = new AbortController();
  const layers = buildEditorShell(container, options, lifetime.signal);
  const { shadow, root, viewport } = layers;
  const store = new EditorStore(
    initialState(options.spec, { revision: options.revision, readOnly: options.readOnly === true })
  );
  const context = new EditorContext(store, options.host, layers, lifetime.signal);
  const view = new BoardView(context);
  const actions = new Actions(context);
  // The overlay's handles call into the pointer controller, which is built
  // right after (it needs the overlay) — resolved through this holder.
  const late: { pointer?: PointerController } = {};
  const overlayView = new OverlayView(context, overlayCallbacks(store, actions, late));
  const late2: { bar?: SelectionBar } = {};
  const text = createTextEditor(context, view, actions, () => late2.bar?.openLink());
  const pointer = new PointerController(context, view, overlayView, actions, text, lifetime.signal);
  late.pointer = pointer;
  const popovers = new Popovers(root);
  const exporter = new Exporter(context);
  const clipboard = new Clipboard(context, actions, pointer, (file) => exporter.import(file));
  const persistence = new Persistence(context, lifetime.signal);
  const search = new SearchBar(context, overlayView);
  watchFieldLimits(root, lifetime.signal);
  actions.hooks = actionHooks({ text, exporter, clipboard, persistence, search }, () =>
    selectionBar.openLink()
  );
  installKeyboard(context, actions, pointer);
  installContextMenu(context, actions, popovers, pointer, text);
  const toolbars = new Toolbars(context, actions, popovers);
  const selectionBar = new SelectionBar(context, actions, popovers);
  late2.bar = selectionBar;
  const comments = new CommentsUI(context, actions);
  const frames = new FramesPanel(context, actions, popovers);
  const workshop = new WorkshopUI(context, actions);

  const panels: ChromePanels = { toolbars, selectionBar, comments, frames, workshop };
  const renderChrome = () => renderPanels(panels, pointer);
  const surfaces = { store, view, overlayView, search, popovers, text, panels, renderChrome };
  const onChange = (change: Change) => applyChange(change, surfaces);
  const fitOnce = viewportFitter(context, store, overlayView);
  const unsubscribe = store.subscribe((_state, change) => onChange(change));
  const resize = observeViewport(viewport, () => {
    fitOnce();
    onChange("camera");
  });

  view.render(store.state.spec);
  view.applyCamera(store.state.camera);
  renderChrome();
  requestAnimationFrame(fitOnce);

  return {
    getSpec: () => store.state.spec,
    saveNow: () => persistence.saveNow(),
    flush: async () => {
      if (lifetime.signal.aborted) return;
      commitOpenFields(layers, text, comments);
      await persistence.flush();
    },
    pull: () => persistence.pull(),
    focus: () => root.focus({ preventScroll: true }),
    destroy: () => {
      lifetime.abort();
      unsubscribe();
      resize?.disconnect();
      workshop.dispose();
      comments.dispose();
      context.stopCamera();
      shadow.replaceChildren();
    }
  };
}
