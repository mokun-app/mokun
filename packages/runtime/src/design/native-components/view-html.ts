import type { Arg, Closure, Expr } from "./swift-expr.js";
import type { ViewDecl } from "./swift-read.js";
import { splitCallee } from "./tokens.js";
import { byLabel, word } from "./view-args.js";
import { el, serialize, type El } from "./view-dom.js";
import { applyModifier } from "./view-modifiers.js";
import { lengthCss, note, textOf, type Bound, type Env, type ViewContext } from "./view-context.js";

/**
 * A SwiftUI view as the static web markup its `body` writes: stacks as flex
 * boxes, text as spans, the view's modifiers as inline CSS on the tokens it
 * names, other views of the codebase inlined with the arguments the caller
 * gave. The first branch of an `if` / `switch` and one pass of a `ForEach` are
 * shown. A view from outside the codebase is an empty labeled box, a platform
 * symbol a placeholder — both told in the notes. Never run, never rendered by
 * Swift: the recreation is a maintained copy, not a screenshot.
 */

/**
 * Views inlined into one another; a deeper one is shown as a box.
 * @provenance design
 */
const MAX_INLINE_DEPTH = 3;

const FLEX_ALIGN: Readonly<Record<string, string>> = {
  leading: "flex-start",
  top: "flex-start",
  center: "center",
  trailing: "flex-end",
  bottom: "flex-end",
  firstTextBaseline: "baseline",
  lastTextBaseline: "baseline"
};

function stack(
  direction: "row" | "column",
  args: readonly Arg[],
  closures: readonly Closure[],
  env: Env
): El {
  const style: Record<string, string> = { display: "flex", "flex-direction": direction };
  const align = FLEX_ALIGN[word(byLabel(args, "alignment")) ?? ""];
  if (align) style["align-items"] = align;
  const spacing = byLabel(args, "spacing");
  const gap = spacing ? lengthCss(spacing, env, "spacing") : null;
  if (gap) style.gap = gap;
  return el("div", style, closures[0] ? statements(closures[0].body, env) : []);
}

function layers(args: readonly Arg[], closures: readonly Closure[], env: Env): El {
  const node = el("div", { display: "grid", "justify-items": "center", "align-items": "center" });
  const name = word(byLabel(args, "alignment")) ?? "";
  if (/leading/i.test(name)) node.style.set("justify-items", "start");
  if (/trailing/i.test(name)) node.style.set("justify-items", "end");
  if (/^top/i.test(name)) node.style.set("align-items", "start");
  if (/^bottom/i.test(name)) node.style.set("align-items", "end");
  for (const child of closures[0] ? statements(closures[0].body, env) : []) {
    child.style.set("grid-area", "1 / 1");
    node.kids.push(child);
  }
  return node;
}

const symbol = (name: string, env: Env): El => {
  note(env, "platform symbols (SF Symbols) are placeholders: the web has no copy of them");
  return el(
    "span",
    {
      display: "inline-block",
      width: "1em",
      height: "1em",
      "background-color": "currentColor",
      opacity: "0.35",
      "border-radius": "0.2em",
      "flex-shrink": "0"
    },
    [],
    [
      ["data-symbol", name],
      ["role", "img"],
      ["aria-label", name]
    ]
  );
};

function label(args: readonly Arg[], closures: readonly Closure[], env: Env): El {
  const [title] = args.filter((arg) => !arg.label).map((arg) => arg.value);
  const systemImage = byLabel(args, "systemImage");
  const kids: Array<El | string> = [];
  if (title || systemImage) {
    if (systemImage) kids.push(symbol(textOf(systemImage, env), env));
    if (title) kids.push(textOf(title, env));
  } else {
    for (const closure of closures) kids.push(...statements(closure.body, env));
  }
  return el("span", { display: "inline-flex", "align-items": "center", gap: "0.4em" }, kids);
}

function button(args: readonly Arg[], closures: readonly Closure[], env: Env): El {
  const reset = {
    appearance: "none",
    background: "none",
    border: "0",
    padding: "0",
    font: "inherit",
    color: "inherit",
    cursor: "pointer",
    "text-align": "inherit"
  };
  const [title] = args.filter((arg) => !arg.label).map((arg) => arg.value);
  const content =
    closures.find((closure) => closure.label === "label") ??
    (title ? undefined : closures[closures.length - 1]);
  const kids: Array<El | string> = content
    ? statements(content.body, env)
    : title
      ? [textOf(title, env)]
      : [];
  return el("button", reset, kids, [["type", "button"]]);
}

/** The bindings a call gives the view it inlines: arguments by label, the trailing closures by `content` / their label, defaults for the rest. */
function bindings(
  target: ViewDecl,
  args: readonly Arg[],
  closures: readonly Closure[],
  env: Env
): Map<string, Bound> {
  const scope = new Map<string, Bound>();
  for (const prop of target.props) {
    const given = args.find((arg) => arg.label === prop.name);
    if (given) scope.set(prop.name, { expr: given.value, env });
    else if (prop.fallback)
      scope.set(prop.name, {
        expr: prop.fallback,
        env: { ...env, view: target, scope: new Map() }
      });
  }
  for (const closure of closures) {
    const name = closure.label ?? "content";
    scope.set(name, { stmts: closure.body, env });
  }
  return scope;
}

function inline(
  target: ViewDecl,
  args: readonly Arg[],
  closures: readonly Closure[],
  env: Env
): El[] {
  if (env.depth >= MAX_INLINE_DEPTH)
    return [el("div", {}, [target.name], [["data-view", target.name]])];
  env.ctx.inlined.add(target.name);
  const inner: Env = {
    ctx: env.ctx,
    view: target,
    scope: bindings(target, args, closures, env),
    depth: env.depth + 1
  };
  return statements(target.body, inner);
}

function unknownView(name: string, closures: readonly Closure[], env: Env): El[] {
  // A view type is written capitalized; a lower-case callee is a function whose result is not followed.
  if (!/^\p{Lu}/u.test(name)) {
    note(env, `${name}() is a function call and is not followed`);
    return [];
  }
  note(
    env,
    `${name} is not a view this import recreates (a framework view, a shape or a type it does not read) and is shown as an empty box`
  );
  return [
    el("div", {}, closures[0] ? statements(closures[0].body, env) : [], [["data-view", name]])
  ];
}

const CONTAINERS = new Set([
  "Group",
  "NavigationStack",
  "NavigationView",
  "GeometryReader",
  "TabView",
  "Section",
  "ViewThatFits"
]);

function image(args: readonly Arg[], env: Env): El {
  const system = byLabel(args, "systemName");
  if (system) return symbol(textOf(system, env), env);
  const [first] = args.filter((arg) => !arg.label).map((arg) => arg.value);
  return el(
    "div",
    { "background-color": "currentColor", opacity: "0.15" },
    [],
    [
      ["data-asset", first ? textOf(first, env) : ""],
      ["role", "img"]
    ]
  );
}

/** A form control, labeled or filled with its first argument where it has one. */
function control(name: string, first: Expr | undefined, env: Env): El {
  switch (name) {
    case "Toggle":
      return el("label", { display: "inline-flex", "align-items": "center", gap: "0.5em" }, [
        el("input", {}, [], [["type", "checkbox"]]),
        first ? textOf(first, env) : ""
      ]);
    case "TextEditor":
      return el("textarea", { font: "inherit" });
    case "Slider":
      return el("input", {}, [], [["type", "range"]]);
    default:
      return el(
        "input",
        { font: "inherit" },
        [],
        [
          ["type", name === "SecureField" ? "password" : "text"],
          ["placeholder", first ? textOf(first, env) : ""]
        ]
      );
  }
}

function shape(name: string, args: readonly Arg[], env: Env): El {
  const radius: Record<string, string> = {
    Rectangle: "0",
    Circle: "50%",
    Ellipse: "50%",
    Capsule: "9999px"
  };
  const corner = byLabel(args, "cornerRadius");
  const css =
    name === "RoundedRectangle" && corner
      ? lengthCss(corner, env, "corner radius")
      : (radius[name] ?? null);
  return el("div", { background: "currentColor", ...(css ? { "border-radius": css } : {}) });
}

/** One pass of a `ForEach`, its parameters bound to their own names. */
function oneEntry(closure: Closure | undefined, env: Env): El[] {
  if (!closure) return [];
  const scope = new Map(env.scope);
  for (const param of closure.params)
    scope.set(param, { expr: { k: "path", parts: [param], implicit: false }, env });
  return statements(closure.body, { ...env, scope });
}

/** A view written as `Name(args) { closures }`. */
function construct(
  name: string,
  args: readonly Arg[],
  closures: readonly Closure[],
  env: Env
): El[] {
  const [first] = args.filter((arg) => !arg.label).map((arg) => arg.value);
  switch (name) {
    case "VStack":
    case "LazyVStack":
      return [stack("column", args, closures, env)];
    case "HStack":
    case "LazyHStack":
      return [stack("row", args, closures, env)];
    case "ZStack":
      return [layers(args, closures, env)];
    case "ScrollView":
      return [
        el("div", { overflow: "auto" }, closures[0] ? statements(closures[0].body, env) : [])
      ];
    case "List":
    case "Form":
      return [
        el(
          "div",
          { display: "flex", "flex-direction": "column" },
          closures[0] ? statements(closures[0].body, env) : []
        )
      ];
    case "Text":
      return [el("span", {}, first ? [textOf(first, env)] : [])];
    case "Image":
      return [image(args, env)];
    case "Label":
      return [label(args, closures, env)];
    case "Button":
      return [button(args, closures, env)];
    case "Toggle":
    case "TextField":
    case "SecureField":
    case "TextEditor":
    case "Slider":
      return [control(name, first, env)];
    case "ProgressView":
      return [el("progress", {})];
    case "Divider":
      return [
        el("hr", {
          border: "0",
          "border-top": "1px solid currentColor",
          opacity: "0.2",
          margin: "0",
          width: "100%"
        })
      ];
    case "Spacer":
      return [el("div", { flex: "1 1 0", "min-width": "0", "min-height": "0" })];
    case "Rectangle":
    case "RoundedRectangle":
    case "Circle":
    case "Capsule":
    case "Ellipse":
      return [shape(name, args, env)];
    case "EmptyView":
      return [];
    case "ForEach":
      return oneEntry(closures[0], env);
    default: {
      const target = env.ctx.views.get(name);
      if (target) return inline(target, args, closures, env);
      if (CONTAINERS.has(name))
        return closures[0]
          ? [el("div", { display: "contents" }, statements(closures[0].body, env))]
          : [];
      return unknownView(name, closures, env);
    }
  }
}

function render(expr: Expr, env: Env): El[] {
  switch (expr.k) {
    case "call": {
      const callee = splitCallee(expr.fn);
      if (!callee) return [];
      if (expr.fn.k === "member") {
        return applyModifier(render(expr.fn.base, env), callee.name, expr.args, expr.closures, env);
      }
      if (expr.fn.k === "path" && expr.fn.parts.length === 1) {
        const bound = env.scope.get(callee.name);
        if (bound && "stmts" in bound) return statements(bound.stmts, bound.env);
        const helper = env.view.helpers.get(callee.name);
        if (helper) return statements(helper, env);
        return construct(callee.name, expr.args, expr.closures, env);
      }
      return [];
    }
    case "path": {
      const name = expr.parts[0];
      const bound = expr.parts.length === 1 && name ? env.scope.get(name) : undefined;
      if (bound && "stmts" in bound) return statements(bound.stmts, bound.env);
      const helper = expr.parts.length === 1 && name ? env.view.helpers.get(name) : undefined;
      return helper ? statements(helper, env) : [];
    }
    case "branch": {
      const first = expr.branches[0];
      return first ? statements(first, env) : [];
    }
    default:
      return [];
  }
}

function statements(list: readonly Expr[], env: Env): El[] {
  return list.flatMap((expr) => render(expr, env));
}

/** The markup of a view's `body` with `props` bound as the caller (a `#Preview`) gave them. */
export function recreateView(view: ViewDecl, args: readonly Arg[], ctx: ViewContext): string {
  const caller: Env = { ctx, view, scope: new Map(), depth: 0 };
  const env: Env = { ctx, view, scope: bindings(view, args, [], caller), depth: 0 };
  return statements(view.body, env).map(serialize).join("\n");
}
