import {
  codeComponentFiles,
  type CodeComponents,
  type CodeComponentsInput
} from "./design-system-code-components.js";
import { COMPONENTS_FILE } from "./design-system-components.js";
import { nativeComponentFiles, type NativeComponents } from "./design-system-native-components.js";
import type { PreviewRenderer } from "./native-components/pictures.js";

/**
 * The components of a codebase whatever its clients are: the web importer's
 * React, Svelte and Vue components and the native importer's SwiftUI recreations in one
 * catalog, one `tokens.json`. The web side runs first so the native side can
 * compare its tokens with the web client's and avoid its component ids.
 */

const encoder = new TextEncoder();

export interface CodeAndNativeInput extends CodeComponentsInput {
  /** Renders a native view to a picture (see `native-components/pictures.ts`); none runs by default. */
  previews?: PreviewRenderer;
  /** An absolute folder of PNGs named after the native views. */
  picturesDir?: string;
}

/** `web` and `native` as one result; null when neither found a component or a token. */
export function mergeNative(
  web: CodeComponents | null,
  native: NativeComponents | null
): CodeComponents | null {
  if (!native) return web;
  const base: CodeComponents = web ?? {
    files: new Map(),
    index: [],
    warnings: [],
    namespace: null,
    rendered: 0,
    described: 0,
    tokens: null,
    readme: ""
  };
  const files = new Map(base.files);
  for (const [name, bytes] of native.files) files.set(name, bytes);
  const index = [...base.index, ...native.index];
  if (index.length > 0)
    files.set(COMPONENTS_FILE, encoder.encode(`${JSON.stringify(index, null, 2)}\n`));
  const heading = web ? "" : "# SwiftUI components\n\n";
  const readme = `${base.readme.trimEnd()}${base.readme ? "\n\n" : heading}${native.readme.join("\n\n")}\n`;
  return {
    ...base,
    files,
    index,
    warnings: [...base.warnings, ...native.warnings],
    described: base.described + native.index.length,
    tokens: base.tokens,
    readme
  };
}

/** The web and the native components of the codebase under `input.root`. */
export async function codeAndNativeComponentFiles(
  input: CodeAndNativeInput
): Promise<CodeComponents | null> {
  const web = await codeComponentFiles(input);
  const native = await nativeComponentFiles({
    root: input.root,
    webTokens: web?.tokens?.json ?? null,
    takenIds: web?.index.map((entry) => entry.id) ?? [],
    ...(input.picturesDir ? { picturesDir: input.picturesDir } : {}),
    ...(input.resync ? { resync: input.resync } : {}),
    ...(input.previews ? { render: input.previews } : {})
  });
  return mergeNative(web, native);
}
