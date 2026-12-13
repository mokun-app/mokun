/**
 * The design preview agent: runs inside a design page shown natively (Mac
 * WKWebView, Tauri iframe), injected by the runtime route
 * (`GET /api/artifacts/<sid>/<ref>?view=design`). It answers the host's modes
 * (pick an element for a reference, an edit or a comment), draws comment pins,
 * the selection outline and the Edit-mode / Tweaks preview, and reports scroll, keys,
 * picks, a deck's slide and a motion page's film (`motion-sync.ts`). Behavior
 * lives here and in the runtime; hosts only relay (`protocol.ts`).
 */

import {
  EDITABLE_STYLE_PROPERTIES,
  PICKED_STYLE_PROPERTIES,
  SELECTION_MAX_ELEMENTS
} from "../design/design-edit-properties.js";
import {
  parsePickedElement,
  type PickedElement,
  pickedElementLabel,
  pickedElementSelector
} from "../tools/browser-pane/browser-pane-pick-reference.js";
import { moveDeck, readDeckPosition } from "./deck-sync.js";
import {
  escapeBelongsToPage,
  historyKeyOf,
  historyKeyWhenIdle,
  pageKeyOf,
  reachedEditable,
  EDITABLE
} from "./agent-keys.js";
import { DirectManipulation } from "./direct-edit.js";
import { InlineText, ownTextRuns } from "./inline-text.js";
import { MOTION_BRIDGE_NAMES, MotionSync } from "./motion-sync.js";
import { pickedImageFact } from "./picked-image.js";
import { PAGE_OVERLAY_COLORS } from "./overlay-colors.js";
import { installPageEdges } from "./page-edges.js";
import { measurePaint } from "./paint-probe.js";
import {
  ariaOf,
  clearElementOutline,
  describeElement,
  drawElementOutline,
  findElementBySelector,
  hitTestPoint,
  type PageHit
} from "./page-functions.js";
import { pointedElement } from "./page-pointing.js";
import {
  applyPreviewAttributes,
  applyPreviewStyles,
  paintCommentMarkers,
  readElementStyle
} from "./page-overlays.js";
import {
  DESIGN_PREVIEW_AGENT_CHANNEL,
  DESIGN_PREVIEW_HOST_KEY,
  parseDesignPreviewHostMessage,
  zoomKeyOf,
  type DesignPreviewAgentMessage,
  type DesignPreviewElement,
  type DesignPreviewHostMessage,
  type DesignPreviewMode
} from "./protocol.js";

interface MessageChannel {
  postMessage(message: unknown): void;
}

type AgentWindow = Window & {
  webkit?: { messageHandlers?: Record<string, MessageChannel | undefined> };
  mokunDesignPreview?: { receive(message: unknown): void };
};

const HOVER_SLOT = "__mokunPickOverlay";
const SELECTION_SLOT = "__mokunSelectionOverlay";
const selectionSlot = (index: number): string =>
  index === 0 ? SELECTION_SLOT : `${SELECTION_SLOT}${index}`;
// @provenance design scroll events coalesce into one report per interval
const SCROLL_REPORT_MS = 100;

/**
 * Where agent messages go, or null when this frame is not the shown page:
 * the WebKit handler (Mac: the page is the web view's top frame), else the
 * parent frame (Tauri: the page is an iframe directly inside the app). Every
 * HTML document of a design view carries the agent — a page reached by a link
 * too — so a frame the page itself embeds must stay silent instead of
 * answering for the page.
 */
export function designPreviewSender(
  win: AgentWindow
): ((msg: DesignPreviewAgentMessage) => void) | null {
  const handler = win.webkit?.messageHandlers?.[DESIGN_PREVIEW_AGENT_CHANNEL];
  if (handler) return win.top === win ? (msg) => handler.postMessage(msg) : null;
  if (win.parent && win.parent !== win && win.parent === win.top) {
    return (msg) => win.parent.postMessage({ [DESIGN_PREVIEW_AGENT_CHANNEL]: msg }, "*");
  }
  return null;
}

export { escapeBelongsToPage, historyKeyOf };

export class DesignPreviewAgent {
  private mode: DesignPreviewMode = "none";
  /** Edit mode stays on across picks (the host asked for `sticky`); only ever true with `mode === "edit"`. */
  private sticky = false;
  /** Selectors of the selected elements, primary first: the host's `setSelection` or the user's picks. */
  private selections: string[] = [];
  /** Outlines drawn for the selection, so a shrunken selection clears the rest. */
  private outlined = 0;
  private scrollTimer = 0;
  private selectionFrame = 0;
  /** Last reported selection box: unchanged boxes are not sent again. */
  private selectionSig = "";
  /** Last reported deck position: unchanged positions are not sent again. */
  private deckSig = "";
  private isReady = false;
  private readonly observer: MutationObserver;
  private readonly text: InlineText;
  private readonly motion: MotionSync;
  private readonly direct: DirectManipulation;

  constructor(
    private readonly win: AgentWindow,
    private readonly send: (msg: DesignPreviewAgentMessage) => void
  ) {
    this.observer = new MutationObserver((records) => {
      // The motion state the agent writes on every poll is not a page change.
      const pageChanged = records.some(
        (record) =>
          !(
            record.type === "attributes" &&
            record.attributeName === MOTION_BRIDGE_NAMES.stateAttribute
          )
      );
      if (!pageChanged) return;
      this.scheduleSelection();
      this.motion.watch();
    });
    this.motion = new MotionSync(win, (state) => send({ type: "motion", ...state }));
    this.text = new InlineText(
      win.document,
      (selector, text, runs) =>
        send({ type: "textEdited", selector, text, ...(runs ? { runs } : {}) }),
      (selector) => send({ type: "textDone", selector })
    );
    this.direct = new DirectManipulation(win, {
      picking: () => this.mode !== "none" && !this.sticky,
      gestureStarted: () => clearElementOutline(HOVER_SLOT),
      selections: () => this.selections,
      editingText: () => this.text.active,
      reselect: (selectors) => {
        this.selections = selectors;
        this.placeSelection();
      },
      send
    });
  }

  /**
   * A mode or a selected element is on: the page is being worked on, so
   * nothing it authored may react to the user's clicks and keys (a deck
   * advancing, a link leaving). Leaving the mode and clearing the selection
   * gives the page back.
   */
  private get held(): boolean {
    return this.mode !== "none" || this.selections.length > 0;
  }

  /**
   * Keys the page must not see. A sticky edit mode with nothing selected and no
   * text typed leaves them to the page (a deck's arrows move its slides); its
   * pointer presses are still taken.
   */
  private get keysHeld(): boolean {
    if (this.selections.length > 0 || this.text.active) return true;
    return this.mode !== "none" && !this.sticky;
  }

  start(): void {
    const { win } = this;
    installPageEdges(win);
    // Before the listeners below: it takes a gesture's events ahead of them.
    this.direct.start();
    win.addEventListener("scroll", () => this.onScroll(), { passive: true });
    win.addEventListener("resize", () => this.scheduleSelection());
    win.addEventListener("mousemove", (event) => this.onMove(event), true);
    // The pointer left the page (the window, the frame, or a native control over it): nothing is hovered.
    win.addEventListener("mouseout", (event) => {
      if (event.isTrusted && event.relatedTarget === null) clearElementOutline(HOVER_SLOT);
    });
    for (const kind of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"]) {
      win.addEventListener(kind, (event) => this.onPress(event as MouseEvent), true);
    }
    for (const kind of ["touchstart", "touchend"]) {
      win.addEventListener(kind, (event) => this.holdFromPage(event), true);
    }
    win.addEventListener("keydown", (event) => this.onKey(event), true);
    for (const kind of ["keyup", "keypress"]) {
      win.addEventListener(kind, (event) => this.holdFromPage(event), true);
    }
    win.addEventListener("keydown", (event) => this.onPageEscape(event));
    win.document.addEventListener("slidechange", () => this.reportDeck(), true);
    win.addEventListener("message", (event) => {
      if (event.source !== win.parent || win.parent === win) return;
      const data = event.data as Record<string, unknown> | null;
      if (data && typeof data === "object" && DESIGN_PREVIEW_HOST_KEY in data) {
        this.receive(data[DESIGN_PREVIEW_HOST_KEY]);
      }
    });
    const doc = win.document;
    if (doc.readyState === "loading") {
      doc.addEventListener("DOMContentLoaded", () => this.ready(), { once: true });
    } else {
      this.ready();
    }
  }

  /** A host → agent message (Mac calls this through `window.mokunDesignPreview.receive`). */
  receive(raw: unknown): void {
    const msg = parseDesignPreviewHostMessage(raw);
    if (msg) this.apply(msg);
  }

  private apply(msg: DesignPreviewHostMessage): void {
    switch (msg.type) {
      case "setMode":
        this.setMode(msg.mode, msg.sticky === true);
        return;
      case "setMarkers":
        paintCommentMarkers(msg.markers, PAGE_OVERLAY_COLORS);
        return;
      case "setSelection":
        this.selections = msg.selector === null ? [] : [msg.selector];
        this.selectionSig = "";
        this.placeSelection();
        return;
      case "setPreviewStyles":
        this.direct.clearPreview();
        applyPreviewStyles(msg.css);
        return;
      case "setDirectEdit":
        this.direct.setEnabled(msg.enabled);
        return;
      case "probePaint":
        void measurePaint(this.win).then((report) => this.send({ type: "paint", ...report }));
        return;
      case "setPreviewAttributes":
        applyPreviewAttributes(msg.attributes);
        return;
      case "scrollTo":
        this.win.scrollTo(msg.x, msg.y);
        return;
      case "deckGo":
        moveDeck(this.win, msg);
        return;
      case "motionGo":
        this.motion.go(msg);
        return;
      case "setTextEditing":
        this.text.set(msg.selector, msg.text, msg.runs);
        return;
      case "pointerLeft":
        clearElementOutline(HOVER_SLOT);
        return;
    }
  }

  private ready(): void {
    const { win } = this;
    const root = win.document.documentElement;
    if (root) {
      this.observer.observe(root, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true
      });
    }
    this.send({
      type: "ready",
      url: win.location.href,
      title: win.document.title,
      scroll: { x: win.scrollX, y: win.scrollY },
      viewport: { width: win.innerWidth, height: win.innerHeight }
    });
    this.isReady = true;
    this.reportDeck();
    this.motion.watch();
  }

  /** Tell the host which slide of a deck page shows; silent for any other page. */
  private reportDeck(): void {
    if (!this.isReady) return;
    const at = readDeckPosition(this.win.document);
    if (!at) return;
    const sig = `${at.index}/${at.total}`;
    if (sig === this.deckSig) return;
    this.deckSig = sig;
    this.send({ type: "deck", index: at.index, total: at.total });
  }

  private setMode(mode: DesignPreviewMode, sticky = false): void {
    this.mode = mode;
    this.sticky = sticky && mode === "edit";
    this.direct.refresh();
    const root = this.win.document.documentElement;
    if (mode === "none") {
      clearElementOutline(HOVER_SLOT);
      if (root) root.style.removeProperty("cursor");
    } else if (root) {
      // A sticky selection is the page's normal state: its own cursors show.
      if (this.sticky) root.style.removeProperty("cursor");
      else root.style.setProperty("cursor", "crosshair", "important");
    }
  }

  private onScroll(): void {
    this.scheduleSelection();
    if (this.scrollTimer) return;
    this.scrollTimer = this.win.setTimeout(() => {
      this.scrollTimer = 0;
      this.send({ type: "scroll", x: this.win.scrollX, y: this.win.scrollY });
    }, SCROLL_REPORT_MS);
  }

  private onMove(event: MouseEvent): void {
    if (!event.isTrusted || this.mode === "none") return;
    drawElementOutline(
      HOVER_SLOT,
      this.pointAt(event.clientX, event.clientY),
      true,
      PAGE_OVERLAY_COLORS
    );
  }

  /**
   * What a hover outlines and a click picks at a point. Sticky edit mode names
   * what the user sees (`page-pointing.ts`): nothing on the page's backdrop.
   */
  private pointAt(x: number, y: number): PageHit | null {
    const hit = hitTestPoint(x, y);
    if (!hit || !this.sticky) return hit;
    const el = pointedElement(hit.el);
    if (!el || el === hit.el) return el ? hit : null;
    // The hit's box carries the offset of the frames it is in; the named ancestor shares them.
    const own = hit.el.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return {
      el,
      left: box.left + hit.left - own.left,
      top: box.top + hit.top - own.top,
      width: box.width,
      height: box.height
    };
  }

  /** While a mode is on, presses never reach the page; the click picks. */
  private onPress(event: MouseEvent): void {
    if (!event.isTrusted || event.button !== 0) return;
    if (this.direct.press(event)) return;
    // Caret, word double-click and drag-selection inside the typed element are the browser's.
    if (this.text.owns(event)) {
      this.holdFromPage(event);
      return;
    }
    if (event.type === "dblclick" && this.typeFromDoubleClick(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (this.mode === "none") {
      this.holdFromPage(event);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "click") {
      this.pick(event.clientX, event.clientY, event.shiftKey || event.metaKey || event.ctrlKey);
    }
  }

  /**
   * A double-click on the selected element types into it (a click only selected it). The host may not have
   * named the element for typing yet; then typing starts when it does.
   */
  private typeFromDoubleClick(event: MouseEvent): boolean {
    if (this.text.armedAt(event)) return this.text.type({ x: event.clientX, y: event.clientY });
    const selector = this.selections[0];
    const el = selector ? findElementBySelector(selector) : null;
    if (!selector || !el || !event.composedPath().includes(el)) return false;
    this.text.typeWhenArmed(selector);
    return true;
  }

  /** Enter on the selected element types into it; a key a text field or the page's own editor has is theirs. */
  private typeFromEnter(event: KeyboardEvent): boolean {
    if (event.key !== "Enter" || event.isComposing) return false;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
    if (reachedEditable(event, EDITABLE) || !this.text.type()) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  }

  /**
   * A press or key while an element is selected stays out of the page's
   * handlers. The browser's own response is left alone inside the element
   * being typed into (caret, selection, typing) and cancelled elsewhere, so a
   * click cannot move on.
   */
  private holdFromPage(event: Event): void {
    if (!event.isTrusted) return;
    if (event instanceof KeyboardEvent ? !this.keysHeld : !this.held) return;
    if (event instanceof KeyboardEvent && event.key === "Escape") return;
    event.stopImmediatePropagation();
    if (event instanceof MouseEvent && !this.text.owns(event)) event.preventDefault();
  }

  /**
   * A click while a mode is on. A Shift-, Cmd- or Ctrl-click adds the element to the
   * selection or takes it out and leaves the mode on (a comment pins one element, so
   * it never collects); any other click replaces the selection and ends the mode.
   */
  private pick(x: number, y: number, additive: boolean): void {
    const purpose = this.mode;
    if (purpose === "none") return;
    const hit = this.pointAt(x, y);
    const emptyPage =
      !hit || hit.el === this.win.document.documentElement || hit.el === this.win.document.body;
    if (this.sticky && !additive && emptyPage) {
      this.send({ type: "deselected" });
      return;
    }
    if (!hit) return;
    const element = parsePickedElement(
      describeElement(hit.el, PICKED_STYLE_PROPERTIES),
      ariaOf(hit.el)
    );
    if (!element) return;
    // An edit's selector is applied to the page source; one relative to a shadow
    // root or to a frame inside the page would name another element there. The
    // page itself may sit in the host's iframe (Tauri), so "in a frame" means a
    // document other than the one this agent drives, not `top !== window`.
    const inNestedFrame = hit.el.ownerDocument !== this.win.document;
    if (purpose === "edit" && (element.shadow || inNestedFrame)) {
      this.send({ type: "pickRefused", purpose, reason: element.shadow ? "shadow" : "frame" });
      return;
    }
    const selector = pickedElementSelector(element.path);
    if (purpose !== "comment" && (additive || this.sticky || this.selections.length > 0)) {
      this.selections = additive ? toggled(this.selections, selector) : [selector];
      this.placeSelection();
      if (this.selections.length === 0) return;
    }
    const picks = this.selections.length > 0 && purpose !== "comment" ? this.selectionFacts() : [];
    const primary = picks[0] ?? { selector, element };
    // A plain pick ends the mode, as in the browser pane; collecting and a sticky mode keep it.
    const collecting = additive && purpose !== "comment";
    if (!collecting && !this.sticky) this.setMode("none");
    this.send({
      type: "picked",
      purpose,
      element: primary.element as DesignPreviewElement,
      selector: primary.selector,
      label: pickedElementLabel(primary.element),
      ...(purpose === "edit" ? this.editFacts(primary.selector) : {}),
      collecting,
      elements: (picks.length > 0 ? picks : [primary]).map(
        (pick) => pick.element as DesignPreviewElement
      )
    });
  }

  /** An edit pick's style, with the own text runs of a line that carries inline markup, and the facts of an image. */
  private editFacts(selector: string) {
    const read = readElementStyle(selector, EDITABLE_STYLE_PROPERTIES);
    const el = read && read.text === undefined ? findElementBySelector(selector) : null;
    const runs = el ? ownTextRuns(el) : null;
    const style = read && runs ? { ...read, runs } : read;
    return { ...(style ? { style } : {}), ...pickedImageFact(selector) };
  }

  /** The facts of each selected element still on the page, in selection order. */
  private selectionFacts(): Array<{ selector: string; element: PickedElement }> {
    return this.selections.flatMap((selected) => {
      const el = findElementBySelector(selected);
      const element = el
        ? parsePickedElement(describeElement(el, PICKED_STYLE_PROPERTIES), ariaOf(el))
        : null;
      return element ? [{ selector: pickedElementSelector(element.path), element }] : [];
    });
  }

  /** Zoom and history keys, and Esc while a mode is on (the mode takes it before the page does). */
  private onKey(event: KeyboardEvent): void {
    if (!event.isTrusted || this.direct.key(event)) return;
    const zoom = zoomKeyOf(event);
    if (zoom) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.send({ type: "zoomKey", key: zoom });
      return;
    }
    const history = historyKeyWhenIdle(event, this.win.navigator.platform, this.text.active);
    if (history) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.send({ type: "historyKey", direction: history });
      return;
    }
    // Forwarded, never consumed: whether the page also sees it is `holdFromPage`'s rule.
    const letter = pageKeyOf(event, this.mode, this.text.active);
    if (letter) this.send({ type: "pageKey", key: letter });
    // A sticky mode with nothing selected leaves Esc to the page, like any key.
    const takesEscape = this.mode !== "none" && (!this.sticky || this.keysHeld);
    if (event.key !== "Escape" || !takesEscape) {
      if (this.typeFromEnter(event)) return;
      this.text.guardKey(event);
      this.holdFromPage(event);
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!this.sticky) this.setMode("none");
    this.send({ type: "escape" });
  }

  /**
   * Esc the page left alone, typed outside inputs and dialogs: the host's
   * window never sees keys typed into the frame, so it learns of it here.
   */
  private onPageEscape(event: KeyboardEvent): void {
    if (!event.isTrusted || event.key !== "Escape" || (this.mode !== "none" && this.keysHeld))
      return;
    if (!this.text.owns(event) && escapeBelongsToPage(event)) return;
    this.send({ type: "escape" });
  }

  private scheduleSelection(): void {
    if (this.selections.length === 0 || this.selectionFrame) return;
    this.selectionFrame = this.win.requestAnimationFrame(() => {
      this.selectionFrame = 0;
      this.placeSelection();
    });
  }

  /** Outline the selected elements and tell the host where the primary is now. */
  private placeSelection(): void {
    this.direct.refresh();
    const viewport = { width: this.win.innerWidth, height: this.win.innerHeight };
    const boxes = this.selections.map((selected) => {
      const el = findElementBySelector(selected);
      return el ? el.getBoundingClientRect() : null;
    });
    boxes.forEach((box, index) =>
      drawElementOutline(
        selectionSlot(index),
        box ? { left: box.left, top: box.top, width: box.width, height: box.height } : null,
        false,
        PAGE_OVERLAY_COLORS
      )
    );
    for (let index = boxes.length; index < this.outlined; index++) {
      clearElementOutline(selectionSlot(index));
    }
    this.outlined = boxes.length;
    const primary = boxes[0] ?? null;
    // `setSelection` resets the signature: a host's own clear is not reported back, a collected selection that
    // shrank to nothing is.
    if (boxes.length === 0 && this.selectionSig === "") return;
    const rect = primary
      ? {
          x: Math.round(primary.left),
          y: Math.round(primary.top),
          width: Math.round(primary.width),
          height: Math.round(primary.height)
        }
      : null;
    const sig = JSON.stringify([rect, viewport]);
    if (sig === this.selectionSig) return;
    this.selectionSig = sig;
    this.send({ type: "selectionRect", rect, viewport });
  }
}

/** `selector` added to the selection, or taken out when it is in; a full selection takes no more. */
function toggled(selections: readonly string[], selector: string): string[] {
  if (selections.includes(selector)) return selections.filter((entry) => entry !== selector);
  return selections.length < SELECTION_MAX_ELEMENTS ? [...selections, selector] : [...selections];
}

/** Boot once per shown page; exposes `window.mokunDesignPreview.receive` for the Mac host. */
export function bootDesignPreviewAgent(win: AgentWindow): DesignPreviewAgent | null {
  if (win.mokunDesignPreview) return null;
  const send = designPreviewSender(win);
  if (!send) return null;
  const agent = new DesignPreviewAgent(win, send);
  Object.defineProperty(win, DESIGN_PREVIEW_AGENT_CHANNEL, {
    value: Object.freeze({ receive: (message: unknown) => agent.receive(message) }),
    configurable: false,
    writable: false
  });
  agent.start();
  return agent;
}
