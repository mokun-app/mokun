import type { Framework } from "./framework.js";

/**
 * What a bundle's entry module takes from each framework: the imports of its
 * runtime and the function that mounts one component with sample props and
 * answers `{ ok, error? }`. `entrySource` (`bundle.ts`) puts the kits of the
 * frameworks present together; a framework without entries contributes
 * nothing, so a bundle holds only the runtimes it needs.
 */

export interface MountKit {
  /** Suffix of the mount function when several frameworks share a bundle (`mountReact`). */
  name: string;
  imports: readonly string[];
  /** The mount function, declared as `fn`. */
  define(fn: string): string;
}

const REACT: MountKit = {
  name: "React",
  imports: [
    'import * as React from "react";',
    'import { createRoot } from "react-dom/client";',
    'import { flushSync } from "react-dom";'
  ],
  define: (fn) => `
class Boundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { Boundary.last = error; }
  render() { return this.state.failed ? null : this.props.children; }
}
export function ${fn}(element, name, props) {
  const Component = components[name];
  if (!Component) return { ok: false, error: "unknown component " + name };
  let failure = null;
  Boundary.last = null;
  const root = createRoot(element, {
    onUncaughtError(error) { failure = error; },
    onCaughtError(error) { failure = error; },
    onRecoverableError() {}
  });
  try {
    flushSync(() => root.render(React.createElement(Boundary, null, React.createElement(Component, props || {}))));
  } catch (error) { failure = error; }
  failure = failure || Boundary.last;
  return failure ? { ok: false, error: String((failure && failure.message) || failure) } : { ok: true };
}
`
};

/** A text `children` becomes the snippet a Svelte 5 component renders with `{@render children()}`; `$$slots` lets a Svelte 4 `<slot/>` render it too. */
const SVELTE: MountKit = {
  name: "Svelte",
  imports: [
    'import { mount as svelteMount, flushSync as svelteFlush, createRawSnippet } from "svelte";'
  ],
  define: (fn) => `
function ${fn}(element, name, props) {
  const Component = components[name];
  if (!Component) return { ok: false, error: "unknown component " + name };
  try {
    const given = Object.assign({}, props || {});
    if (typeof given.children === "string") {
      const text = given.children.replace(/&/g, "&amp;").replace(/</g, "&lt;");
      given.children = createRawSnippet(() => ({ render: () => "<span>" + text + "</span>" }));
      given.$$slots = { default: true };
    }
    svelteMount(Component, { target: element, props: given });
    svelteFlush();
    return { ok: true };
  } catch (error) { return { ok: false, error: String((error && error.message) || error) }; }
}
`
};

/** A text `children` becomes the default slot, never a prop; Vue renders synchronously, so the markup is in the DOM on return. */
const VUE: MountKit = {
  name: "Vue",
  imports: ['import { createApp as vueCreateApp, h as vueH } from "vue";'],
  define: (fn) => `
function ${fn}(element, name, props) {
  const Component = components[name];
  if (!Component) return { ok: false, error: "unknown component " + name };
  let failure = null;
  try {
    const given = Object.assign({}, props || {});
    const text = typeof given.children === "string" ? given.children : null;
    delete given.children;
    const slots = text === null ? undefined : { default: () => text };
    const app = vueCreateApp({ render: () => vueH(Component, given, slots) });
    app.config.errorHandler = (error) => { failure = error; };
    app.mount(element);
  } catch (error) { failure = error; }
  return failure ? { ok: false, error: String((failure && failure.message) || failure) } : { ok: true };
}
`
};

/** In the order their code appears in an entry. */
export const MOUNT_KITS: ReadonlyArray<readonly [Framework, MountKit]> = [
  ["react", REACT],
  ["svelte", SVELTE],
  ["vue", VUE]
];
