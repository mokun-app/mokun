import path from "node:path";

import {
  COMPONENTS_FILE,
  type ComponentEntry,
  type ComponentProp
} from "../design-system-components.js";
import { frameworksOf, SINGLE_FILE_EXTENSIONS } from "./framework.js";
import { renderRequest } from "./samples.js";

/**
 * `components/<id>.md`: what one code component is, from the catalog entry
 * and the props its source declares — where it comes from, its props, the
 * variants its snippet holds, the sample props its picture was made with and
 * how a page mounts it. Facts only; the snippet and the source are the rest.
 */

const code = (text: string): string => `\`${text.replace(/`/g, "'")}\``;

function propLine(prop: ComponentProp): string {
  const facts = [
    prop.type ? code(prop.type) : "type not declared",
    prop.required ? "required" : "optional",
    ...(prop.default ? [`default ${code(prop.default)}`] : [])
  ];
  return `- ${code(prop.name)}: ${facts.join(", ")}`;
}

export interface ReadmeInput {
  entry: ComponentEntry;
  /** The component's export name on `window.<Namespace>`; null when the component is not in the bundle. */
  mountKey: string | null;
  /** The bundle's namespace; null when no bundle was written. */
  namespace: string | null;
  /** The export of its source module that holds the component. */
  exportName: string;
}

/** The README of one code component. */
export function componentReadme({ entry, mountKey, namespace, exportName }: ReadmeInput): string {
  const props = entry.props ?? [];
  const sample = renderRequest(mountKey ?? entry.title, entry.title, props);
  const base = sample.variants[0]?.props ?? {};
  const varied = props.find((prop) => (prop.values?.length ?? 0) >= 2);
  const labels = sample.variants.flatMap((variant) => (variant.label ? [variant.label] : []));
  const lines = [
    `# ${entry.title}`,
    "",
    ...(entry.source ? [`Source: ${code(entry.source)}, export ${code(exportName)}.`] : []),
    `Snippet: ${code(entry.html)}${entry.picture ? `; picture: ${code(entry.picture)}` : ""}.`,
    ...entry.notes.map((note) => `State: ${note}.`),
    "",
    "## Props",
    "",
    ...(props.length > 0 ? props.map(propLine) : ["The source declares none."]),
    "",
    "## Variants",
    "",
    varied && labels.length > 0
      ? `${code(varied.name)} takes ${(varied.values ?? []).map(code).join(", ")}; the snippet holds the default and one element per other value (${labels.map(code).join(", ")}), each marked with \`data-variant\`.`
      : "The snippet holds one element; the source declares no union prop to vary.",
    "",
    "## Sample",
    "",
    "The props the snippet and the picture were made with (children is the component's name; a required prop is given a value by its type, one of any other type is left unset):",
    "",
    "```json",
    JSON.stringify(base, null, 2),
    "```"
  ];
  if (mountKey && namespace) {
    lines.push(
      "",
      "## Use",
      "",
      "Load `components/bundle.css` and `components/bundle.js`, then:",
      "",
      "```js",
      `window.${namespace}.mount(element, ${JSON.stringify(mountKey)}, ${JSON.stringify(base)});`,
      "```"
    );
  }
  const built = entry.inputs ?? [];
  if (built.length > 0) {
    lines.push(
      "",
      "## Built from",
      "",
      "The component is stale when one of these files differs from its hash:",
      "",
      ...built.map((input) => `- ${code(input.file)} ${code(input.hash)}`)
    );
  }
  return `${lines.join("\n")}\n`;
}

/** What the draft folder's README says about the bundle's stylesheet when Tailwind made it. */
export const tailwindSentence = (sheet: string): string =>
  `\`bundle.css\` ends with the Tailwind CSS Mokun compiled from ${code(sheet)} for the classes the bundle uses; a theme kept in a JavaScript config or plugin is not part of it.`;

export interface SystemReadmeInput {
  index: readonly ComponentEntry[];
  rendered: number;
  described: number;
  namespace: string | null;
  tokens: { count: number; flagged: number } | null;
  tailwind?: { sheet: string; error?: string };
}

/** The README of a code components draft folder. */
export function systemReadme(root: string, out: SystemReadmeInput, total: number): string {
  const lines = [
    `# ${frameworksOf(out.index)} components of ${path.basename(root)}`,
    "",
    `${out.index.length} of ${total} components found are listed in \`${COMPONENTS_FILE}\` (id, title, source file, props). ${out.rendered} snippets are the browser's output of the real component mounted with sample props (one element per variant of its first literal-union prop); ${out.described} are described: the static markup the source writes, with classes and text but without anything computed at run time. A snippet carries \`data-component\` on its top-level elements.`,
    "",
    `Components were found as exported capitalized functions that write JSX and as ${SINGLE_FILE_EXTENSIONS.map((ext) => `\`${ext}\``).join(" / ")} files, exposed through a package entry or a barrel (\`index\`), or imported by two or more other modules.`
  ];
  if (out.namespace) {
    lines.push(
      "",
      `\`components/bundle.js\` (with \`bundle.css\`) assigns \`window.${out.namespace}\`: each component by name, and \`mount(element, name, props)\` renders one into an element. It carries its own ${frameworksOf(out.index)}. \`components/bundle.d.ts\` types it from the props the sources declare; \`components/<id>.md\` says per component what it takes, which variants its snippet holds, the sample props of its picture and the files it was built from.`
    );
  }
  if (out.tailwind && !out.tailwind.error) lines.push("", tailwindSentence(out.tailwind.sheet));
  if (out.tokens) {
    lines.push(
      "",
      `\`tokens.json\` lists ${out.tokens.count} custom properties of the codebase's stylesheets with where each is used${out.tokens.flagged > 0 ? ` and ${out.tokens.flagged} text colors with a contrast below 4.5:1 on a background they are used on` : ""}.`
    );
  }
  return `${lines.join("\n")}\n`;
}
