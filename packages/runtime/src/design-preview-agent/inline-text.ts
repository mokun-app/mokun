import { TEXT_RUN_INLINE_TAGS } from "../design/design-edit-properties.js";
import { reachedEditable, EDITABLE } from "./agent-keys.js";
import { findElementBySelector } from "./page-functions.js";

/**
 * Edit mode's typing: the leaf element the host names (or a line whose child
 * elements are inline phrasing only, edited as its own text runs) is the
 * element the page types into. Naming it only arms it (its draft shows, a
 * click on it is a plain selection); a double-click on it or Enter while it is
 * armed makes it editable in the page itself, so selecting its text and typing
 * or deleting works where the user sees it. When typing ends the typed text
 * stays shown until the written page reloads; the saved text reaches the page
 * source through the runtime (`design-text-edit.ts`), never from this DOM.
 */

/** The own text nodes of an element that show text, in document order. */
function ownTextNodes(el: Element): Text[] {
  return Array.from(el.childNodes).filter(
    (node): node is Text => node.nodeType === 3 && (node.nodeValue ?? "").trim() !== ""
  );
}

/** Whether every child element, at any depth, is an inline phrasing element. */
function onlyInline(el: Element): boolean {
  return Array.from(el.children).every(
    (child) => TEXT_RUN_INLINE_TAGS.has(child.localName) && onlyInline(child)
  );
}

/**
 * The own text of a line that carries inline markup, one entry per text node of
 * the element itself: null for a leaf (it edits as `text`) and for an element
 * that is not such a line.
 */
export function ownTextRuns(el: Element): string[] | null {
  if (el.children.length === 0 || !onlyInline(el)) return null;
  const nodes = ownTextNodes(el);
  return nodes.length > 0 ? nodes.map((node) => (node.nodeValue ?? "").trim()) : null;
}

interface EditedElement {
  el: HTMLElement;
  selector: string;
  /** The text and `contenteditable` attribute the page had. */
  text: string;
  editable: string | null;
  /** For a line with inline markup: its own text nodes as the page had them, and the child elements' `contenteditable`. */
  runs: {
    nodes: Array<{ node: Text; data: string }>;
    html: string;
    children: Array<[HTMLElement, string | null]>;
  } | null;
  /** Whether the element is editable now; an armed element only shows its draft. */
  typing: boolean;
  onInput: () => void;
}

/** A leaf element of the document that shows text, or a line of inline markup with own text: what a text edit can place. */
function editableTarget(doc: Document, selector: string): HTMLElement | null {
  let el: Element | null = null;
  try {
    el = doc.querySelector(selector);
  } catch {
    return null;
  }
  if (!(el instanceof HTMLElement)) return null;
  if (el.children.length > 0) return ownTextRuns(el) ? el : null;
  return (el.textContent ?? "").trim() === "" ? null : el;
}

const runsMatch = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((run, index) => run === b[index]);

export class InlineText {
  private edited: EditedElement | null = null;
  /** A double-click reached the element before the host named it: typing starts when it does. */
  private wanted: string | null = null;

  constructor(
    private readonly doc: Document,
    private readonly report: (selector: string, text: string, runs?: string[]) => void,
    private readonly done: (selector: string) => void,
    private readonly typing: (selector: string) => void = () => {}
  ) {}

  /** Arm, move or end the element; `text` is the draft it should show, `runs` the draft of each own text node. */
  set(selector: string | null, text?: string, runs?: string[]): void {
    const wanted = this.wanted;
    this.wanted = null;
    if (selector === null) {
      this.end();
      return;
    }
    if (this.edited?.selector !== selector) {
      this.end();
      if (!this.arm(selector)) return;
    }
    if (runs !== undefined) this.showRuns(runs);
    else if (text !== undefined) this.show(text);
    if (wanted === selector) this.type();
  }

  /** An element is being typed into. */
  get active(): boolean {
    return this.edited?.typing === true;
  }

  /** Whether the event happened inside the armed element that is not typed into yet. */
  armedAt(event: Event): boolean {
    const edited = this.edited;
    return edited !== null && !edited.typing && event.composedPath().includes(edited.el);
  }

  /** Make the armed element editable, the caret where the pointer is (at the end for a key). */
  type(at?: { x: number; y: number }): boolean {
    const edited = this.edited;
    if (!edited || edited.typing) return false;
    edited.typing = true;
    const { el, runs } = edited;
    const text = el.textContent ?? "";
    // Plain-text editing keeps the source's indentation and line breaks visible.
    if (!runs && text !== text.trim()) el.textContent = text.trim();
    for (const [child] of runs?.children ?? []) child.setAttribute("contenteditable", "false");
    el.setAttribute("contenteditable", "plaintext-only");
    // Engines without plaintext-only treat the value as invalid.
    if (el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
    el.addEventListener("input", edited.onInput);
    el.focus({ preventScroll: true });
    if (!at || !this.caretAt(el, at)) this.caretToEnd(el);
    this.typing(edited.selector);
    return true;
  }

  /** Type in `selector` as soon as the host names it. */
  typeWhenArmed(selector: string): void {
    this.wanted = selector;
  }

  /**
   * A double-click on the selected element types into it (a click only selected it). The host may not have
   * named the element for typing yet; then typing starts when it does.
   */
  typeFromDoubleClick(event: MouseEvent, selector: string | undefined): boolean {
    if (this.armedAt(event)) return this.type({ x: event.clientX, y: event.clientY });
    const el = selector ? findElementBySelector(selector) : null;
    if (!selector || !el || !event.composedPath().includes(el)) return false;
    this.typeWhenArmed(selector);
    return true;
  }

  /** Enter on the selected element types into it; a key a text field or the page's own editor has is theirs. */
  typeFromEnter(event: KeyboardEvent): boolean {
    if (event.key !== "Enter" || event.isComposing) return false;
    if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
    if (reachedEditable(event, EDITABLE) || !this.type()) return false;
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  }

  /** Whether the event happened inside the element being typed into. */
  owns(event: Event): boolean {
    return this.active && event.composedPath().includes(this.edited!.el);
  }

  /**
   * Texts are single-flow: no key writes a line break or moves the focus. Enter and Tab ask the host to end the
   * typing (`done`); the host owns the session, so nothing ends here. A key during IME composition is the IME's.
   */
  guardKey(event: KeyboardEvent): void {
    if (!this.edited || !this.owns(event) || event.isComposing) return;
    if (event.key !== "Enter" && event.key !== "Tab") return;
    event.preventDefault();
    if (event.key === "Tab" || !event.shiftKey) this.done(this.edited.selector);
  }

  private arm(selector: string): boolean {
    const el = editableTarget(this.doc, selector);
    if (!el) return false;
    const isRun = el.children.length > 0;
    const onInput = (): void => {
      const text = (el.textContent ?? "").trim();
      if (isRun)
        this.report(
          selector,
          text,
          ownTextNodes(el).map((n) => (n.nodeValue ?? "").trim())
        );
      else this.report(selector, text);
    };
    const text = el.textContent ?? "";
    this.edited = {
      el,
      selector,
      text,
      runs: isRun
        ? {
            nodes: ownTextNodes(el).map((node) => ({ node, data: node.data })),
            html: el.innerHTML,
            children: Array.from(el.children)
              .filter((child): child is HTMLElement => child instanceof HTMLElement)
              .map((child): [HTMLElement, string | null] => [
                child,
                child.getAttribute("contenteditable")
              ])
          }
        : null,
      editable: el.getAttribute("contenteditable"),
      typing: false,
      onInput
    };
    return true;
  }

  /** The draft in the element; what the user already typed there stays untouched (so does the caret). */
  private show(text: string): void {
    const edited = this.edited;
    if (!edited || (edited.el.textContent ?? "").trim() === text.trim()) return;
    edited.el.textContent = text;
    if (edited.typing) this.caretToEnd(edited.el);
  }

  /** The drafts in the element's own text nodes, whitespace around each kept; only when the line still has that many. */
  private showRuns(runs: readonly string[]): void {
    const edited = this.edited;
    if (!edited) return;
    const { el } = edited;
    const nodes = ownTextNodes(el);
    if (nodes.length !== runs.length) return;
    if (
      runsMatch(
        nodes.map((node) => (node.nodeValue ?? "").trim()),
        runs.map((run) => run.trim())
      )
    )
      return;
    nodes.forEach((node, index) => {
      const data = node.data;
      const lead = /^\s*/.exec(data)![0];
      const trail = data.slice(data.trimEnd().length);
      node.data = lead + runs[index]!.trim() + trail;
    });
    if (edited.typing) this.caretToEnd(el);
  }

  private end(): void {
    const edited = this.edited;
    if (!edited) return;
    this.edited = null;
    if (!edited.typing) return;
    const { el } = edited;
    el.removeEventListener("input", edited.onInput);
    // What the user typed stays shown until the written page reloads; a host that drops the draft sends the old text first.
    if (edited.runs) this.settleRuns(el, edited.runs);
    if (edited.editable === null) el.removeAttribute("contenteditable");
    else el.setAttribute("contenteditable", edited.editable);
    if (this.doc.activeElement === el) el.blur();
  }

  /** The inline children get their own attributes back; a line the user restructured cannot be written, so its source markup returns. */
  private settleRuns(el: HTMLElement, runs: NonNullable<EditedElement["runs"]>): void {
    const intact =
      runs.nodes.every(({ node }) => node.parentNode === el) &&
      runs.children.every(([child]) => child.parentNode === el);
    if (!intact) {
      el.innerHTML = runs.html;
      return;
    }
    for (const [child, editable] of runs.children) {
      if (editable === null) child.removeAttribute("contenteditable");
      else child.setAttribute("contenteditable", editable);
    }
  }

  /** Put the caret where the pointer is; false when that is not inside the element. */
  private caretAt(el: HTMLElement, at: { x: number; y: number }): boolean {
    const range = this.doc.caretRangeFromPoint?.(at.x, at.y);
    const selection = this.doc.getSelection();
    if (!range || !selection || !el.contains(range.startContainer)) return false;
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }

  private caretToEnd(el: HTMLElement): void {
    const selection = this.doc.getSelection();
    if (!selection) return;
    const range = this.doc.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}
