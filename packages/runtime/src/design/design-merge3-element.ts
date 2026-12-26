/** One element's own parts merged three ways: its attributes, a text, the design edits block. */

import { DESIGN_EDITS_STYLE_ID, parseEditRuleBody, renderEditRules } from "./design-edits.js";
import {
  emit,
  sideOf,
  type ChangeSide,
  type Ctx,
  type Patch,
  type Trio
} from "./design-merge3-changes.js";
import type { MergeNode } from "./design-merge3-tree.js";

const quote = (value: string): string => (value.includes('"') ? `'${value}'` : `"${value}"`);

function startTag(ctx: Ctx, ours: MergeNode, attrs: ReadonlyMap<string, string>): string {
  const written = ctx.ours.slice(ours.start, ours.contentStart);
  const body = [...attrs].map(([name, value]) => ` ${name}=${quote(value)}`).join("");
  return `<${ours.tag}${body}${written.endsWith("/>") ? " />" : ">"}`;
}

const norm = (value: string | undefined): string | undefined =>
  value === undefined ? undefined : value.replace(/\s+/g, " ").trim();

export function mergeAttrs(ctx: Ctx, nodes: Trio, path: string): void {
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

export function mergeText(ctx: Ctx, nodes: Trio, owner: MergeNode, path: string): void {
  const { base, ours, theirs } = nodes;
  const side = sideOf(ours.fp === base.fp, theirs.fp === base.fp);
  emit(ctx, { id: path, side, action: "changed", label: owner }, [
    { start: ours.start, end: ours.end, text: ctx.theirs.slice(theirs.start, theirs.end) }
  ]);
}

export const isEditsBlock = (node: MergeNode): boolean =>
  node.tag === "style" && node.attrs.get("id") === DESIGN_EDITS_STYLE_ID;

/** The design edits block merges per rule: two people styling different elements never conflict. */
export function mergeEditRules(
  ctx: Ctx,
  nodes: Partial<Trio> & Omit<Trio, "base">,
  path: string
): void {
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
