/**
 * A stable identity for the per-message action handlers. The app rebuilds the
 * handler bag (fresh closures, fresh port objects) on every render; memoized
 * rows would then re-render on each stream frame. `useStableActions` returns
 * one object whose functions delegate to the latest bag and which is replaced
 * only when its shape changes (a handler appears or disappears, or a data
 * value such as the created-file catalog changes).
 */

import { useRef } from "react";
import { isRecord } from "../../domain/is-record.js";

interface Leaf {
  path: readonly string[];
  isFunction: boolean;
  value: unknown;
}

function leavesOf(bag: Record<string, unknown>, path: readonly string[] = []): Leaf[] {
  const leaves: Leaf[] = [];
  for (const [key, value] of Object.entries(bag)) {
    const next = [...path, key];
    if (isRecord(value) && Object.keys(value).length > 0) leaves.push(...leavesOf(value, next));
    else leaves.push({ path: next, isFunction: typeof value === "function", value });
  }
  return leaves;
}

function sameLeaves(a: readonly Leaf[], b: readonly Leaf[]): boolean {
  return (
    a.length === b.length &&
    a.every((leaf, index) => {
      const other = b[index]!;
      return (
        leaf.isFunction === other.isFunction &&
        leaf.path.join("\0") === other.path.join("\0") &&
        (leaf.isFunction || Object.is(leaf.value, other.value))
      );
    })
  );
}

function lookup(bag: unknown, path: readonly string[]): { owner: unknown; value: unknown } {
  let owner: unknown = undefined;
  let value: unknown = bag;
  for (const key of path) {
    owner = value;
    value = isRecord(value) ? value[key] : undefined;
  }
  return { owner, value };
}

function assemble(leaves: readonly Leaf[], latest: { current: unknown }): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const leaf of leaves) {
    let node = root;
    for (const key of leaf.path.slice(0, -1)) {
      const child = node[key];
      if (isRecord(child)) node = child;
      else {
        const created: Record<string, unknown> = {};
        node[key] = created;
        node = created;
      }
    }
    const last = leaf.path[leaf.path.length - 1]!;
    node[last] = leaf.isFunction
      ? (...args: unknown[]): unknown => {
          const { owner, value } = lookup(latest.current, leaf.path);
          return typeof value === "function"
            ? (value as (...rest: unknown[]) => unknown).apply(owner, args)
            : undefined;
        }
      : leaf.value;
  }
  return root;
}

export function useStableActions<T extends object>(actions: T): T;
export function useStableActions<T extends object>(actions: T | undefined): T | undefined;
export function useStableActions<T extends object>(actions: T | undefined): T | undefined {
  const latest = useRef<unknown>(actions);
  latest.current = actions;
  const memo = useRef<{ leaves: Leaf[]; stable: T } | null>(null);
  if (!actions) {
    memo.current = null;
    return undefined;
  }
  const leaves = leavesOf(actions as Record<string, unknown>);
  if (!memo.current || !sameLeaves(memo.current.leaves, leaves)) {
    memo.current = { leaves, stable: assemble(leaves, latest) as T };
  }
  return memo.current.stable;
}
