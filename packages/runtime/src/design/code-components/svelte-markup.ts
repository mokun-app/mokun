import { MAX_DEPTH, MAX_NODES, type JsxAttr, type JsxNode } from "./jsx.js";
import { nodesOf, type AstNode } from "./ast-node.js";
import { attributeText, fragmentNodes, rootIdentifier } from "./svelte-ast.js";

/**
 * The markup of a Svelte template as the same plain data a React component's
 * JSX becomes (`jsx.ts`): elements with the attributes whose value is written
 * out, text, and slots where a value is computed — `{label}` names the prop,
 * `{@render children()}` and `<slot />` are `children`. A child component,
 * an `{#if}` or an `{#each}` shows what it wraps. Nothing here runs it.
 */

interface Budget {
  nodes: number;
}

function attributesOf(element: AstNode): JsxAttr[] {
  return nodesOf(element.attributes).flatMap((attr): JsxAttr[] => {
    const name = typeof attr.name === "string" ? attr.name : "";
    if (attr.type !== "Attribute" || !name || /^on/i.test(name)) return [];
    const value = attributeText(attr.value);
    return value === "" ? [] : [{ name, value }];
  });
}

function read(nodes: readonly AstNode[], budget: Budget, depth: number): JsxNode[] {
  if (depth > MAX_DEPTH) return [];
  return nodes.flatMap((node): JsxNode[] => {
    if (budget.nodes >= MAX_NODES) return [];
    budget.nodes += 1;
    switch (node.type) {
      case "Text": {
        const text = typeof node.data === "string" ? node.data.replace(/\s+/g, " ") : "";
        return text.trim() ? [{ kind: "text", text }] : [];
      }
      case "ExpressionTag":
        return [{ kind: "slot", name: rootIdentifier(node.expression) ?? "value" }];
      case "RenderTag":
        return [{ kind: "slot", name: rootIdentifier(node.expression) ?? "children" }];
      case "SlotElement":
        return [{ kind: "slot", name: "children" }];
      case "RegularElement": {
        const tag = typeof node.name === "string" ? node.name : "";
        return tag
          ? [
              {
                kind: "element",
                tag,
                attrs: attributesOf(node),
                children: read(fragmentNodes(node.fragment), budget, depth + 1)
              }
            ]
          : [];
      }
      case "Component":
      case "SvelteFragment":
      case "KeyBlock":
        return read(fragmentNodes(node.fragment), budget, depth + 1);
      case "IfBlock":
        return read(fragmentNodes(node.consequent), budget, depth + 1);
      case "EachBlock":
        return read(fragmentNodes(node.body), budget, depth + 1);
      default:
        return [];
    }
  });
}

/** The markup of a parsed template's `fragment`. */
export function svelteMarkup(fragment: unknown): JsxNode[] {
  return read(fragmentNodes(fragment), { nodes: 0 }, 0);
}
