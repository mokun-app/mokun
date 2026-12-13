import type { ComponentEntry } from "../design-system-components.js";
import type { Arg } from "./swift-expr.js";
import { exprText } from "./swift-expr.js";

/**
 * `components/<id>.md` of a native component's recreation: the Swift file it
 * mirrors, its props, the token values it uses (the custom property, the
 * value, where the code declares it), the sample the snippet was made with,
 * what was not reproduced, and the files it was built from. Facts only.
 */

const code = (text: string): string => `\`${text.replace(/`/g, "'")}\``;

function propLine(prop: NonNullable<ComponentEntry["props"]>[number]): string {
  const facts = [
    prop.type ? code(prop.type) : "type not declared",
    prop.required ? "required" : "optional",
    ...(prop.values ? [`one of ${prop.values.map(code).join(", ")}`] : []),
    ...(prop.default ? [`default ${code(prop.default)}`] : [])
  ];
  return `- ${code(prop.name)}: ${facts.join(", ")}`;
}

/** The README of one native component's recreation. */
export function nativeReadme(
  entry: ComponentEntry,
  sample: readonly Arg[],
  pictureFrom: string | null,
  unreproduced: readonly string[]
): string {
  const given = sample.flatMap((arg) => {
    const text = exprText(arg.value);
    return arg.label && text ? [`${arg.label}: ${text}`] : [];
  });
  const lines = [
    `# ${entry.title}`,
    "",
    `A web recreation of the SwiftUI view ${code(entry.title)}, written from ${code(entry.source ?? "")}. It is a maintained copy of the source, not the component itself: re-import after the source changes.`,
    `Snippet: ${code(entry.html)}. Reference picture of the real component: ${
      pictureFrom && entry.picture ? `${code(entry.picture)} (${pictureFrom})` : "none was taken"
    }.`,
    "",
    "## Props",
    "",
    ...((entry.props ?? []).length > 0
      ? (entry.props ?? []).map(propLine)
      : ["The source declares none."]),
    "",
    "## Sample",
    "",
    given.length > 0
      ? `The props its \`#Preview\` gives it: ${given.map(code).join(", ")}.`
      : "No `#Preview` gives it props; a required prop shows its name in braces.",
    "",
    "## Tokens",
    ""
  ];
  const tokens = entry.tokens ?? [];
  if (tokens.length === 0) lines.push("It uses no token from the code.");
  else {
    lines.push("| custom property | value | dark | declared |", "| --- | --- | --- | --- |");
    for (const token of tokens) {
      lines.push(
        `| ${code(token.name)} | ${code(token.value)} | ${token.dark ? code(token.dark) : ""} | ${code(token.declared)} |`
      );
    }
  }
  const notes = unreproduced;
  lines.push(
    "",
    "## Not reproduced",
    "",
    ...(notes.length > 0
      ? notes.map((note) => `- ${note}`)
      : ["Nothing the source states was left out."])
  );
  const built = entry.inputs ?? [];
  if (built.length > 0) {
    lines.push(
      "",
      "## Built from",
      "",
      "The recreation is stale when one of these files differs from its hash:",
      "",
      ...built.map((input) => `- ${code(input.file)} ${code(input.hash)}`)
    );
  }
  return `${lines.join("\n")}\n`;
}
