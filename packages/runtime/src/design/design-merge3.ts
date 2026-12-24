import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";
import { DESIGN_EDITS_STYLE_ID, parseEditRuleBody, renderEditRules } from "./design-edits.js";
import { buildMergeTree, matchLists, type MergeNode } from "./design-merge3-tree.js";

/**
 * Taking over a newer version of a copied page: a three-way merge per element
 * of the page the copy started from (`base`), the copy as it is now (`ours`)
 * and the source as it is now (`theirs`). Each element that differs between
 * ours and theirs is one change — `theirs` (only the source changed it: taken),
 * `ours` (only the copy did: kept) or `both` (a conflict: ours stays unless the
 * caller resolves it to theirs). The result is ours' own source with the taken
 * changes spliced in, so formatting and everything unchanged stays byte for
 * byte. The sibling of `whiteboard/whiteboard-merge3.ts`, which merges a typed spec
 * by element id; a page has no spec — items are matched by stable id, else
 * identity, else similarity (`design-merge3-tree.ts`) — so it cannot be
 * extended for this. Without a base every difference is `both`.
 */

export type ChangeSide = "theirs" | "ours" | "both";
export type ChangeAction = "changed" | "added" | "removed" | "reordered";
export type Resolution = "theirs" | "ours";

/** One element that differs between the copy and its source; data only, clients word it (`design-element-names.json`). */
export interface MergeChange {
  /** Stable for the same three inputs: the element's path in the page. */
  id: string;
  side: ChangeSide;
  action: ChangeAction;
  /** The element's tag (`style` for a rule of the design edits block). */
  tag: string;
  /** Its shown text (a rule: its selector), cut short. */
  text?: string;
}

export interface MergeResult {
  changes: MergeChange[];
  counts: Record<ChangeSide, number>;
  /** No base was kept: every difference is `both`. */
  twoWay: boolean;
  /** Ours with the `theirs` changes and the `both` ones resolved to theirs (the rest keep ours). */
  apply(resolutions?: Readonly<Record<string, Resolution>>, conflicts?: Resolution): string;
}

interface Patch {
  start: number;
  end: number;
  text: string;
  seq: number;
}

interface Pending extends MergeChange {
  patches: Patch[];
}

interface Ctx {
  base: string;
  ours: string;
  theirs: string;
  twoWay: boolean;
  out: Pending[];
  seq: number;
}

/**
 * Longest shown text a change carries (Latin-equivalent characters; a label, not a window size).
 * @provenance cap
 */
const MAX_LABEL_CHARS = 60;

const sideOf = (baseIsOurs: boolean, baseIsTheirs: boolean): ChangeSide =>
  baseIsOurs ? "theirs" : baseIsTheirs ? "ours" : "both";

function segment(list: readonly MergeNode[], index: number): string {
  const node = list[index]!;
  return node.key
    ? `${node.tag}#${node.key}`
    : `${node.tag}[${list.slice(0, index).filter((other) => other.tag === node.tag).length}]`;
}

function emit(
  ctx: Ctx,
  change: {
    id: string;
    side: ChangeSide;
    action: ChangeAction;
    label: Pick<MergeNode, "tag" | "text">;
  },
  patches: Array<Omit<Patch, "seq">>
): void {
  const { text } = change.label;
  ctx.out.push({
    id: change.id,
    side: ctx.twoWay ? "both" : change.side,
    action: change.action,
    tag: change.label.tag,
    ...(text ? { text: text.slice(0, latinEquivalentCutIndex(text, MAX_LABEL_CHARS)) } : {}),
    patches: patches.map((patch) => ({ ...patch, seq: ctx.seq++ }))
  });
}

/** Where the whitespace before `at` begins: a removed element takes its own line break with it. */
function leadingSpace(html: string, at: number): number {
  let from = at;
  while (from > 0 && /\s/.test(html[from - 1]!)) from -= 1;
  return from;
}

const quote = (value: string): string => (value.includes('"') ? `'${value}'` : `"${value}"`);

function startTag(ctx: Ctx, ours: MergeNode, attrs: ReadonlyMap<string, string>): string {
  const written = ctx.ours.slice(ours.start, ours.contentStart);
  const body = [...attrs].map(([name, value]) => ` ${name}=${quote(value)}`).join("");
  return `<${ours.tag}${body}${written.endsWith("/>") ? " />" : ">"}`;
}

const norm = (value: string | undefined): string | undefined =>
  value === undefined ? undefined : value.replace(/\s+/g, " ").trim();

function mergeAttrs(ctx: Ctx, nodes: Trio, path: string): void {
  const { base, ours, theirs } = nodes;
  if (ours.implied) return;
  const merged = new Map<string, string>();
  const takingTheirs = new Map<string, string>();
  const flags = { differs: false, theirs: false, conflict: false };
  const names = new Set([...ours.attrs.keys(), ...theirs.attrs.keys(), ...base.attrs.keys()]);
  for (const name of names) {
    const [b, o, t] = [base.attrs.get(name), ours.attrs.get(name), theirs.attrs.get(name)];
    let kept = o;
    let taken = o;
    if (norm(o) !== norm(t)) {
      flags.differs = true;
      if (norm(t) === norm(b)) {
        // Only the copy changed it.
      } else if (norm(o) === norm(b)) {
        kept = taken = t;
        flags.theirs = true;
      } else {
        taken = t;
        flags.conflict = true;
      }
    }
    if (kept !== undefined) merged.set(name, kept);
    if (taken !== undefined) takingTheirs.set(name, taken);
  }
  if (!flags.differs) return;
  const side: ChangeSide = flags.conflict ? "both" : flags.theirs ? "theirs" : "ours";
  const attrs = side === "both" ? takingTheirs : merged;
  const sameAsTheirs =
    attrs.size === theirs.attrs.size && [...attrs].every(([n, v]) => theirs.attrs.get(n) === v);
  const text = sameAsTheirs
    ? ctx.theirs.slice(theirs.start, theirs.contentStart)
    : startTag(ctx, ours, attrs);
  emit(
    ctx,
    { id: `${path}@attrs`, side, action: "changed", label: ours },
    side === "ours" ? [] : [{ start: ours.start, end: ours.contentStart, text }]
  );
}

interface Trio {
  base: MergeNode;
  ours: MergeNode;
  theirs: MergeNode;
}

function mergeText(ctx: Ctx, nodes: Trio, owner: MergeNode, path: string): void {
  const { base, ours, theirs } = nodes;
  const side = sideOf(ours.fp === base.fp, theirs.fp === base.fp);
  emit(ctx, { id: path, side, action: "changed", label: owner }, [
    { start: ours.start, end: ours.end, text: ctx.theirs.slice(theirs.start, theirs.end) }
  ]);
}

const isEditsBlock = (node: MergeNode): boolean =>
  node.tag === "style" && node.attrs.get("id") === DESIGN_EDITS_STYLE_ID;

/** The design edits block merges per rule: two people styling different elements never conflict. */
function mergeEditRules(ctx: Ctx, nodes: Partial<Trio> & Omit<Trio, "base">, path: string): void {
  const bodyOf = (node: MergeNode | undefined, html: string) => {
    const text = node?.kids[0];
    return {
      start: text?.start ?? node?.contentStart ?? 0,
      body: text ? html.slice(text.start, text.end) : ""
    };
  };
  const [b, o, t] = [
    bodyOf(nodes.base, ctx.base),
    bodyOf(nodes.ours, ctx.ours),
    bodyOf(nodes.theirs, ctx.theirs)
  ];
  const spans = (side: { body: string }) =>
    new Map(parseEditRuleBody(side.body).map((s) => [s.selector, s]));
  const [bs, os, ts] = [spans(b), spans(o), spans(t)];
  const canon = (rule: { props: Map<string, string> } | undefined) =>
    rule ? JSON.stringify([...rule.props]) : undefined;
  for (const selector of new Set([...os.keys(), ...ts.keys()])) {
    const [bRule, oRule, tRule] = [bs.get(selector), os.get(selector), ts.get(selector)];
    if (canon(oRule) === canon(tRule)) continue;
    const side = sideOf(canon(oRule) === canon(bRule), canon(tRule) === canon(bRule));
    const rendered = tRule ? renderEditRules(new Map([[selector, tRule.props]])) : "";
    const at = o.start;
    let patch: Omit<Patch, "seq">;
    if (oRule && tRule) patch = { start: at + oRule.start, end: at + oRule.end, text: rendered };
    else if (oRule) {
      const after = o.body[oRule.end] === "\n" ? 1 : 0;
      patch = { start: at + oRule.start, end: at + oRule.end + after, text: "" };
    } else patch = { start: at + o.body.length, end: at + o.body.length, text: `${rendered}\n` };
    emit(
      ctx,
      {
        id: `${path}/rule:${selector}`,
        side,
        action: !oRule ? "added" : !tRule ? "removed" : "changed",
        label: { tag: "style", text: selector }
      },
      side === "ours" ? [] : [patch]
    );
  }
}

/** Base indices of the items of a list in the list's own order: ascending when nothing was moved. */
function orderOf(list: readonly MergeNode[], fromBase: ReadonlyMap<number, number>): number[] {
  return list.flatMap((_, at) => fromBase.get(at) ?? []);
}

const ascending = (order: readonly number[]): boolean =>
  order.every((value, at) => at === 0 || order[at - 1]! < value);

const invert = (map: ReadonlyMap<number, number>): Map<number, number> =>
  new Map([...map].map(([from, to]) => [to, from]));

/** How the item lists of base, ours and theirs line up, shared by the steps of `mergeChildren`. */
interface Lists {
  ctx: Ctx;
  nodes: Trio;
  path: string;
  bo: ReadonlyMap<number, number>;
  bt: ReadonlyMap<number, number>;
  /** Items only ours / only theirs has (not found in base), by index. */
  leftO: number[];
  leftT: number[];
  /** Left-over items of ours and theirs that are one item, by position in `leftO` / `leftT`. */
  direct: ReadonlyMap<number, number>;
  insertion(theirsAt: number): Omit<Patch, "seq">;
  label(node: MergeNode): MergeNode;
  walk(list: readonly MergeNode[], at: number): string;
}

function alignLists(ctx: Ctx, nodes: Trio, path: string): Lists {
  const { base, ours, theirs } = nodes;
  const bo = matchLists(base.kids, ours.kids);
  const bt = matchLists(base.kids, theirs.kids);
  const [oFromBase, tFromBase] = [invert(bo), invert(bt)];
  const leftO = ours.kids.map((_, at) => at).filter((at) => !oFromBase.has(at));
  const leftT = theirs.kids.map((_, at) => at).filter((at) => !tFromBase.has(at));
  const direct = matchLists(
    leftO.map((at) => ours.kids[at]!),
    leftT.map((at) => theirs.kids[at]!)
  );
  const oursOfTheirs = new Map<number, number>();
  for (const [at, from] of tFromBase) if (bo.has(from)) oursOfTheirs.set(at, bo.get(from)!);
  for (const [i, j] of direct) oursOfTheirs.set(leftT[j]!, leftO[i]!);
  return {
    ctx,
    nodes,
    path,
    bo,
    bt,
    leftO,
    leftT,
    direct,
    insertion: (tAt) => {
      let anchor = ours.contentStart;
      for (let k = tAt - 1; k >= 0; k -= 1) {
        const found = oursOfTheirs.get(k);
        if (found !== undefined) {
          anchor = ours.kids[found]!.end;
          break;
        }
      }
      const item = theirs.kids[tAt]!;
      // The item arrives with the line break it had in theirs.
      const from = item.tag === "#text" ? item.start : leadingSpace(ctx.theirs, item.start);
      return { start: anchor, end: anchor, text: ctx.theirs.slice(from, item.end) };
    },
    label: (node) => (node.tag === "#text" ? ours : node),
    walk: (list, at) => `${path}/${segment(list, at)}`
  };
}

/** The items base has: edited on a side, or removed by one. */
function mergeBaseItems(l: Lists): void {
  const { ctx, nodes } = l;
  const { base, ours, theirs } = nodes;
  base.kids.forEach((b, i) => {
    const [oAt, tAt] = [l.bo.get(i), l.bt.get(i)];
    if (oAt !== undefined && tAt !== undefined) {
      const [o, t] = [ours.kids[oAt]!, theirs.kids[tAt]!];
      mergeNode(ctx, { base: b, ours: o, theirs: t }, l.walk(ours.kids, oAt), ours);
    } else if (oAt === undefined && tAt !== undefined) {
      const side = sideOf(false, theirs.kids[tAt]!.fp === b.fp);
      const id = `${l.walk(base.kids, i)}@removed`;
      const patches = side === "ours" ? [] : [l.insertion(tAt)];
      emit(ctx, { id, side, action: "removed", label: l.label(b) }, patches);
    } else if (oAt !== undefined && tAt === undefined) {
      const o = ours.kids[oAt]!;
      const from = o.tag === "#text" ? o.start : leadingSpace(ctx.ours, o.start);
      const id = `${l.walk(ours.kids, oAt)}@removed`;
      const side = sideOf(o.fp === b.fp, false);
      emit(ctx, { id, side, action: "removed", label: l.label(o) }, [
        { start: from, end: o.end, text: "" }
      ]);
    }
  });
}

/** The items base lacks: added on a side, or added alike on both. */
function mergeAddedItems(l: Lists): void {
  const { ctx } = l;
  const { ours, theirs } = l.nodes;
  const directFromTheirs = invert(l.direct);
  l.leftO.forEach((at, n) => {
    if (l.direct.has(n)) return;
    const id = `${l.walk(ours.kids, at)}@added`;
    emit(ctx, { id, side: "ours", action: "added", label: l.label(ours.kids[at]!) }, []);
  });
  l.leftT.forEach((at, n) => {
    const item = theirs.kids[at]!;
    const pairedO = directFromTheirs.get(n);
    if (pairedO === undefined) {
      const id = `${l.walk(theirs.kids, at)}@added`;
      emit(ctx, { id, side: "theirs", action: "added", label: l.label(item) }, [l.insertion(at)]);
      return;
    }
    const oAt = l.leftO[pairedO]!;
    const o = ours.kids[oAt]!;
    if (o.fp === item.fp) return;
    const id = l.walk(ours.kids, oAt);
    if (isEditsBlock(o) && isEditsBlock(item)) {
      return mergeEditRules(ctx, { ours: o, theirs: item }, id);
    }
    const replace = { start: o.start, end: o.end, text: ctx.theirs.slice(item.start, item.end) };
    emit(ctx, { id, side: "both", action: "changed", label: l.label(o) }, [replace]);
  });
}

/** True when the order of an element's items changed on theirs: the content then goes as a unit. */
function mergeOrder(l: Lists): boolean {
  const { ctx, path } = l;
  const { base, ours, theirs } = l.nodes;
  const oOrder = orderOf(ours.kids, invert(l.bo));
  const tOrder = orderOf(theirs.kids, invert(l.bt));
  const label = ours;
  if (!ascending(tOrder) && JSON.stringify(tOrder) !== JSON.stringify(oOrder)) {
    const side = ascending(oOrder) && ours.fp === base.fp ? "theirs" : "both";
    const content = ctx.theirs.slice(theirs.contentStart, theirs.contentEnd);
    emit(ctx, { id: `${path}@order`, side, action: "reordered", label }, [
      { start: ours.contentStart, end: ours.contentEnd, text: content }
    ]);
    return true;
  }
  if (!ascending(oOrder) && ascending(tOrder)) {
    emit(ctx, { id: `${path}@order`, side: "ours", action: "reordered", label }, []);
  }
  return false;
}

function mergeChildren(ctx: Ctx, nodes: Trio, path: string): void {
  const lists = alignLists(ctx, nodes, path);
  if (mergeOrder(lists)) return;
  mergeBaseItems(lists);
  mergeAddedItems(lists);
}

function mergeNode(ctx: Ctx, nodes: Trio, path: string, owner: MergeNode): void {
  const { ours, theirs } = nodes;
  if (ours.fp === theirs.fp) return;
  if (ours.tag === "#text") return mergeText(ctx, nodes, owner, path);
  if (isEditsBlock(ours) && isEditsBlock(theirs)) return mergeEditRules(ctx, nodes, path);
  mergeAttrs(ctx, nodes, path);
  mergeChildren(ctx, nodes, path);
}

function applyPatches(source: string, patches: readonly Patch[]): string {
  const ordered = [...patches].sort((a, b) => b.start - a.start || b.end - a.end || b.seq - a.seq);
  let out = source;
  let floor = source.length;
  for (const patch of ordered) {
    if (patch.end > floor) throw new Error("take-over patches overlap");
    out = out.slice(0, patch.start) + patch.text + out.slice(patch.end);
    floor = patch.start;
  }
  return out;
}

/** Merge `theirs` into `ours` by the page both started from; `base` null: no base kept (two-way). */
export function mergePages(base: string | null, ours: string, theirs: string): MergeResult {
  const oursTree = buildMergeTree(ours);
  const ctx: Ctx = { base: base ?? ours, ours, theirs, twoWay: base === null, out: [], seq: 0 };
  const baseTree = base === null ? oursTree : buildMergeTree(base);
  mergeNode(ctx, { base: baseTree, ours: oursTree, theirs: buildMergeTree(theirs) }, "", oursTree);
  const counts: Record<ChangeSide, number> = { theirs: 0, ours: 0, both: 0 };
  for (const change of ctx.out) counts[change.side] += 1;
  return {
    changes: ctx.out.map(({ patches: _patches, ...change }) => change),
    counts,
    twoWay: ctx.twoWay,
    apply: (resolutions = {}, conflicts = "ours") =>
      applyPatches(
        ours,
        ctx.out
          .filter(
            (change) =>
              change.side === "theirs" ||
              (change.side === "both" && (resolutions[change.id] ?? conflicts) === "theirs")
          )
          .flatMap((change) => change.patches)
      )
  };
}
