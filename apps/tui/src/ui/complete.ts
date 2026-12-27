/** `/` offers the registry and the runtime's commands; `@` asks the runtime for files. */

import type { AutocompleteProvider } from "@earendil-works/pi-tui";

export interface CompletionSource {
  commands(): ReadonlyArray<{ name: string; description: string }>;
  files(query: string): Promise<string[]>;
}

const AT_TOKEN = /(?:^|\s)@([^\s@]*)$/u;

export function createCompletion(source: CompletionSource): AutocompleteProvider {
  return {
    triggerCharacters: ["@"],
    async getSuggestions(lines, cursorLine, cursorCol) {
      const before = (lines[cursorLine] ?? "").slice(0, cursorCol);
      if (cursorLine === 0 && before.startsWith("/") && !before.includes(" ")) {
        const typed = before.slice(1).toLowerCase();
        const all = source.commands();
        const hits = [
          ...all.filter((command) => command.name.startsWith(typed)),
          ...all.filter(
            (command) => !command.name.startsWith(typed) && command.name.includes(typed)
          )
        ];
        const items = hits.map((command) => ({
          value: command.name,
          label: `/${command.name}`,
          description: command.description
        }));
        return items.length ? { items, prefix: before } : null;
      }
      const at = AT_TOKEN.exec(before);
      if (!at) return null;
      const paths = await source.files(at[1] ?? "");
      const items = paths.map((path) => ({ value: path, label: path }));
      return items.length ? { items, prefix: `@${at[1] ?? ""}` } : null;
    },
    applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
      const line = lines[cursorLine] ?? "";
      const head = line.slice(0, cursorCol - prefix.length);
      const inserted = `${prefix.startsWith("/") ? "/" : "@"}${item.value} `;
      const next = [...lines];
      next[cursorLine] = head + inserted + line.slice(cursorCol);
      return { lines: next, cursorLine, cursorCol: head.length + inserted.length };
    }
  };
}
