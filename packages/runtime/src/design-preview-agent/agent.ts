/**
 * The design preview agent: runs inside a design page shown natively (Mac
 * WKWebView, Tauri iframe), injected by the runtime route
 * (`GET /api/artifacts/<sid>/<ref>?view=design`). It answers the host's modes
 * (pick an element for a reference, an edit or a comment), draws comment pins,
 * the selection outline and the Edit-mode / Tweaks preview, and reports scroll, keys,
 * picks, a deck's slide and a motion page's film (`motion-sync.ts`). Behavior
 * lives here and in the runtime; hosts only relay (`protocol.ts`).
 */

import { pickedElementSelector } from "../tools/browser-pane/browser-pane-pick-reference.js";
import { moveDeck, readDeckPosition } from "./deck-sync.js";
import { escapeBelongsToPage, historyKeyOf, hostChordOf, pageKeyOf } from "./agent-keys.js";
import {
  editRefusal,
  pickedElementOf,
  pickedMessage,
  pickTargetAt,
  selectedElements,
  toggled
} from "./agent-pick.js";
import { PageSelection } from "./agent-selection.js";
import { DirectManipulation } from "./direct-edit.js";
import { InlineText } from "./inline-text.js";
import { MOTION_BRIDGE_NAMES, MotionSync } from "./motion-sync.js";
import { PAGE_OVERLAY_COLORS } from "./overlay-colors.js";
import { installPageEdges } from "./page-edges.js";
import { measurePaint } from "./paint-probe.js";
import { clearElementOutline, drawElementOutline } from "./page-functions.js";
import {
  applyPreviewAttributes,
  applyPreviewStyles,
  paintCommentMarkers
} from "./page-overlays.js";
import {
  DESIGN_PREVIEW_HOST_KEY,
  type DesignPreviewAgentMessage,
  type DesignPreviewHostMessage,
  type DesignPreviewMode
} from "./protocol.js";
import { parseDesignPreviewHostMessage } from "./protocol-host-message.js";

const HOVER_SLOT = "__mokunPickOverlay";
// @provenance design scroll events coalesce into one report per interval
const SCROLL_REPORT_MS = 100;

export { escapeBelongsToPage, historyKeyOf };

export class DesignPreviewAgent {
  private mode: DesignPreviewMode = "none";
  /** Edit mode stays on across picks (the host asked for `sticky`); only ever true with `mode === "edit"`. */
  private sticky = false;
  private scrollTimer = 0;
  /** Last reported deck position: unchanged positions are not sent again. */
  private deckSig = "";
  private isReady = false;
  private readonly observer: MutationObserver;
  private readonly text: InlineText;
  private readonly motion: MotionSync;
  private readonly direct: DirectManipulation;
  private readonly selection: PageSelection;

  constructor(
    private readonly win: Window,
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
      this.selection.schedulePlace();
      this.motion.watch();
    });
    this.motion = new MotionSync(win, (state) => send({ type: "motion", ...state }));
    this.text = new InlineText(
      win.document,
      (selector, text, runs) =>
        send({ type: "textEdited", selector, text, ...(runs ? { runs } : {}) }),
      (selector) => send({ type: "textDone", selector })
    );
    this.selection = new PageSelection(win, send, () => this.direct.refresh());
    this.direct = new DirectManipulation(win, {
      picking: () => this.mode !== "none" && !this.sticky,
      gestureStarted: () => clearElementOutline(HOVER_SLOT),
      selections: () => this.selection.selectors,
      editingText: () => this.text.active,
      reselect: (selectors) => {
        this.selection.selectors = selectors;
        this.selection.place();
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
    return this.mode !== "none" || this.selection.selectors.length > 0;
  }

  /**
   * Keys the page must not see. A sticky edit mode with nothing selected and no
   * text typed leaves them to the page (a deck's arrows move its slides); its
   * pointer presses are still taken.
   */
  private get keysHeld(): boolean {
    if (this.selection.selectors.length > 0 || this.text.active) return true;
    return this.mode !== "none" && !this.sticky;
  }

  start(): void {
    const { win } = this;
    installPageEdges(win);
    // Before the listeners below: it takes a gesture's events ahead of them.
    this.direct.start();
    win.addEventListener("scroll", () => this.onScroll(), { passive: true });
    win.addEventListener("resize", () => this.selection.schedulePlace());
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
        this.selection.selectors = msg.selector === null ? [] : [msg.selector];
        this.selection.forgetReport();
        this.selection.place();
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
    this.selection.schedulePlace();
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
      pickTargetAt(event.clientX, event.clientY, this.sticky),
      true,
      PAGE_OVERLAY_COLORS
    );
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
    if (
      event.type === "dblclick" &&
      this.text.typeFromDoubleClick(event, this.selection.selectors[0])
    ) {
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
    const hit = pickTargetAt(x, y, this.sticky);
    const emptyPage =
      !hit || hit.el === this.win.document.documentElement || hit.el === this.win.document.body;
    if (this.sticky && !additive && emptyPage) {
      this.send({ type: "deselected" });
      return;
    }
    if (!hit) return;
    const element = pickedElementOf(hit.el);
    if (!element) return;
    const reason = purpose === "edit" ? editRefusal(hit.el, element, this.win.document) : null;
    if (reason) {
      this.send({ type: "pickRefused", purpose: "edit", reason });
      return;
    }
    const selector = pickedElementSelector(element.path);
    const selected = this.selection.selectors;
    if (purpose !== "comment" && (additive || this.sticky || selected.length > 0)) {
      this.selection.selectors = additive ? toggled(selected, selector) : [selector];
      this.selection.place();
      if (this.selection.selectors.length === 0) return;
    }
    const picks =
      this.selection.selectors.length > 0 && purpose !== "comment"
        ? selectedElements(this.selection.selectors)
        : [];
    const primary = picks[0] ?? { selector, element };
    // A plain pick ends the mode, as in the browser pane; collecting and a sticky mode keep it.
    const collecting = additive && purpose !== "comment";
    if (!collecting && !this.sticky) this.setMode("none");
    this.send(pickedMessage(purpose, primary, picks, collecting));
  }

  /** Zoom and history keys, and Esc while a mode is on (the mode takes it before the page does). */
  private onKey(event: KeyboardEvent): void {
    if (!event.isTrusted || this.direct.key(event)) return;
    const chord = hostChordOf(event, this.win.navigator.platform, this.text.active);
    if (chord) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.send(chord);
      return;
    }
    // Forwarded, never consumed: whether the page also sees it is `holdFromPage`'s rule.
    const letter = pageKeyOf(event, this.mode, this.text.active);
    if (letter) this.send({ type: "pageKey", key: letter });
    // A sticky mode with nothing selected leaves Esc to the page, like any key.
    const takesEscape = this.mode !== "none" && (!this.sticky || this.keysHeld);
    if (event.key !== "Escape" || !takesEscape) {
      if (this.text.typeFromEnter(event)) return;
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
}
