/**
 * The style edits behind direct manipulation — spacing handles, resize and
 * align — as rule patches for the page's edits block (`design-edits.ts`
 * merges them like any style edit, so they win over the page's own rules, are
 * checkpointed with it and undo with it). Values are lengths in the page's own
 * units; nothing else gets through. Reorder changes the source instead
 * (`design-reorder.ts`).
 *
 * Align rule. The runtime has no layout engine, so the page reports the
 * selection's parent (`container`: computed `display` and `flex-direction`).
 *
 * - A flex or grid parent is aligned in with the smallest change: when the
 *   selection is every rendered child, ONE declaration on the parent
 *   (`justify-content`, `align-items`, `justify-items`, `align-content`); when
 *   it is a subset, the cross axis (flex) or either axis (grid) is set on each
 *   selected element (`align-self`, `justify-self`) and never touches the
 *   others. Setting the parent takes back the children's own `align-self` /
 *   `justify-self` edits, which would win over it.
 * - Everything else is refused (`edit_align_unplaceable`) rather than
 *   approximated: a flex main axis for a subset (it needs margins on the
 *   neighbours), distributing across the cross axis, a block parent (auto
 *   margins only work for a box narrower than its container, which the source
 *   cannot say), selections with different parents.
 */

import type { DirectEdit } from "./design-direct-edit.js";
import { SPACING_SIDES } from "./design-direct-edit.js";
import { refuse, type DesignRefusal } from "./design-error.js";
import { pickerSelectorOf, selectOneElement } from "../tools/artifact/design-html-select.js";
import { parseHtmlTree, type HtmlElement } from "../utils/html-tree.js";

/** Rules of the edits block: selector → property → value (`design-edits.ts` `EditRules`). */
type Rules = ReadonlyMap<string, ReadonlyMap<string, string>>;

export interface RulePatch {
  selector: string;
  props: Record<string, string>;
}

export type RulePatches = { ok: true; patches: RulePatch[] } | DesignRefusal;

type StyleDirectEdit = Exclude<DirectEdit, { kind: "reorder" }>;

const LENGTH = /^(?:0|-?(?:\d{1,4}|\d{0,4}\.\d{1,3})(?:px|rem|em|%|vw|vh))$/;

interface LengthRule {
  negative?: boolean;
  auto?: boolean;
}

/** A CSS length the handles write (`24px`), `auto` where it is meaningful, or empty (take the edit back). */
function length(value: string, rule: LengthRule = {}): string | DesignRefusal {
  const trimmed = value.trim();
  if (trimmed === "" || (rule.auto && trimmed === "auto")) return trimmed;
  if (!LENGTH.test(trimmed) || (!rule.negative && trimmed.startsWith("-"))) {
    return refuse("edit_value_refused", { value: trimmed });
  }
  return trimmed;
}

const refused = (value: unknown): value is DesignRefusal =>
  typeof value === "object" && value !== null && "ok" in value && value.ok === false;

function spacingProps(
  edit: Extract<DirectEdit, { kind: "spacing" }>
): Record<string, string> | DesignRefusal {
  const props: Record<string, string> = {};
  const kinds = [
    ["margin", edit.margin, { negative: true, auto: true }],
    ["padding", edit.padding, {}]
  ] as const;
  for (const [name, values, rule] of kinds) {
    for (const side of SPACING_SIDES) {
      const raw = values?.[side];
      if (raw === undefined) continue;
      const value = length(raw, rule);
      if (refused(value)) return value;
      props[`${name}-${side}`] = value;
    }
  }
  if (edit.gap !== undefined) {
    const gap = length(edit.gap);
    if (refused(gap)) return gap;
    props.gap = gap;
  }
  return props;
}

function resizeProps(
  edit: Extract<DirectEdit, { kind: "resize" }>
): Record<string, string> | DesignRefusal {
  const props: Record<string, string> = {};
  for (const name of ["width", "height"] as const) {
    if (edit[name] === undefined) continue;
    const value = length(edit[name], { auto: true });
    if (refused(value)) return value;
    props[name] = value;
  }
  return props;
}

const NOT_RENDERED = new Set(["script", "style", "template", "link", "meta", "noscript", "base"]);

const renderedChildren = (parent: HtmlElement): HtmlElement[] =>
  parent.children.filter(
    (child): child is HtmlElement => child.kind === "element" && !NOT_RENDERED.has(child.tag)
  );

const ALIGN_UNPLACEABLE = refuse("edit_align_unplaceable");

/** `justify-content` / `align-items` words for start / center / end. */
const FLEX_WORDS = { start: "flex-start", center: "center", end: "flex-end" } as const;
const GRID_WORDS = { start: "start", center: "center", end: "end" } as const;

/** The declaration an align makes: on the parent, or on each selected element. */
interface AlignStep {
  property: string;
  value: string;
  scope: "parent" | "elements";
  /** The per-element property the parent's declaration replaces. */
  overrides?: string;
}

function alignStep(
  edit: Extract<DirectEdit, { kind: "align" }>,
  all: boolean
): AlignStep | DesignRefusal {
  const { display, direction } = edit.container;
  const flex = display === "flex" || display === "inline-flex";
  const grid = display === "grid" || display === "inline-grid";
  if (!flex && !grid) return ALIGN_UNPLACEABLE;
  const mode = edit.mode;
  if (mode === "distribute") {
    // Space between: a main-axis distribution of every child.
    const main = flex ? (direction?.startsWith("column") ? "y" : "x") : edit.axis;
    if (!all || edit.axis !== main) return ALIGN_UNPLACEABLE;
    return {
      property: flex ? "justify-content" : edit.axis === "x" ? "justify-content" : "align-content",
      value: "space-between",
      scope: "parent"
    };
  }
  if (flex) {
    const column = direction?.startsWith("column") === true;
    const onMainAxis = (edit.axis === "y") === column;
    if (onMainAxis) {
      if (!all) return ALIGN_UNPLACEABLE;
      const reversed = direction?.endsWith("reverse") === true;
      const flipped = reversed ? { start: "end", center: "center", end: "start" }[mode] : mode;
      return {
        property: "justify-content",
        value: FLEX_WORDS[flipped as keyof typeof FLEX_WORDS],
        scope: "parent"
      };
    }
    return all
      ? {
          property: "align-items",
          value: FLEX_WORDS[mode],
          scope: "parent",
          overrides: "align-self"
        }
      : { property: "align-self", value: FLEX_WORDS[mode], scope: "elements" };
  }
  const items = edit.axis === "x" ? "justify" : "align";
  return all
    ? {
        property: `${items}-items`,
        value: GRID_WORDS[mode],
        scope: "parent",
        overrides: `${items}-self`
      }
    : { property: `${items}-self`, value: GRID_WORDS[mode], scope: "elements" };
}

function alignPatches(
  rules: Rules,
  root: HtmlElement,
  edit: Extract<DirectEdit, { kind: "align" }>
): RulePatches {
  const elements = edit.selectors.map((selector) => selectOneElement(root, selector));
  if (elements.some((el) => !el)) return refuse("edit_target_missing");
  const picked = elements as HtmlElement[];
  const parent = picked[0]!.parent;
  if (!parent || parent.tag === "#document" || parent.tag === "html") return ALIGN_UNPLACEABLE;
  if (picked.some((el) => el.parent !== parent)) {
    return ALIGN_UNPLACEABLE;
  }
  const children = renderedChildren(parent);
  const all = children.every((child) => picked.includes(child));
  const step = alignStep(edit, all);
  if (refused(step)) return step;
  if (step.scope === "elements") {
    return {
      ok: true,
      patches: edit.selectors.map((selector) => ({
        selector,
        props: { [step.property]: step.value }
      }))
    };
  }
  const patches: RulePatch[] = [
    { selector: pickerSelectorOf(root, parent), props: { [step.property]: step.value } }
  ];
  if (step.overrides) {
    for (const [selector, props] of rules) {
      const owner = selectOneElement(root, selector);
      if (owner && children.includes(owner) && props.has(step.overrides)) {
        patches.push({ selector, props: { [step.overrides]: "" } });
      }
    }
  }
  return { ok: true, patches };
}

export function directEditPatches(html: string, rules: Rules, edit: StyleDirectEdit): RulePatches {
  const root = parseHtmlTree(html);
  if (edit.kind === "align") return alignPatches(rules, root, edit);
  if (!selectOneElement(root, edit.selector)) return refuse("edit_target_missing");
  const props = edit.kind === "spacing" ? spacingProps(edit) : resizeProps(edit);
  return refused(props)
    ? props
    : { ok: true, patches: [{ selector: edit.selector.trim(), props }] };
}
