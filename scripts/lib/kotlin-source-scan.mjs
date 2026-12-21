// Reads Kotlin source structure for the Android boundary and size checks: the imports of a file and
// the length of each function. Strings and comments are blanked first so braces inside them do not count.

/** Source with string literals and comments blanked, line structure kept. */
export function codeOnly(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/"""[\s\S]*?"""/g, (m) => m.replace(/[^\n]/g, " "))
    .split("\n")
    .map((line) => line.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\/.*$/, ""))
    .join("\n");
}

/** Fully qualified names of the `import` lines. */
export function importsOf(text) {
  return [...text.matchAll(/^import\s+([\w.]+)/gm)].map((m) => m[1]);
}

/**
 * Every function with its first line and length in lines. A block body ends where its braces balance;
 * an expression body ends before the next line that is indented no deeper than the `fun` line.
 */
export function functionLengths(text) {
  const lines = codeOnly(text).split("\n");
  const found = [];
  for (let i = 0; i < lines.length; i += 1) {
    const head = /^(\s*)(?:[\w@]+\s+)*fun\s+(?:<[^>]*>\s*)?(?:[\w.]+\.)?(\w+)/.exec(lines[i]);
    if (!head) continue;
    const indent = head[1].length;
    let depth = 0;
    let opened = false;
    let end = i;
    for (let j = i; j < lines.length; j += 1) {
      const line = lines[j];
      for (const ch of line) {
        if (ch === "{") {
          depth += 1;
          opened = true;
        } else if (ch === "}") depth -= 1;
      }
      end = j;
      if (opened && depth <= 0) break;
      if (
        !opened &&
        j > i &&
        /\S/.test(line) &&
        line.search(/\S/) <= indent &&
        !/^\s*[).]/.test(line)
      ) {
        end = j - 1;
        while (end > i && !/\S/.test(lines[end])) end -= 1;
        break;
      }
    }
    found.push({ name: head[2], line: i + 1, length: end - i + 1 });
  }
  return found;
}
