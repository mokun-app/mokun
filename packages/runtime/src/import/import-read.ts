/**
 * Source → bundle: pasted text or picked paths become one `ImportBundle`,
 * through the adapter the structure of the files names.
 */
import { readChatgptExport } from "./chatgpt-export.js";
import { readClaudeExport } from "./claude-export.js";
import { detectFormat, type SniffedFile } from "./detect-format.js";
import {
  emptyBundle,
  type ImportApp,
  type ImportBundle,
  type ImportedConversation
} from "./import-bundle.js";
import { readImportPaths } from "./import-source.js";
import { readLibrechatExport } from "./librechat-export.js";
import { readLmstudioFolder } from "./lmstudio-folder.js";
import { readOpenWebuiExport } from "./open-webui-export.js";
import { candidatesFromItems, splitPastedList } from "./pasted-list.js";

export type ImportSource =
  | { kind: "paste"; text: string; app?: ImportApp }
  | { kind: "paths"; paths: string[] };

/** Why a source produced nothing: no path could be read, or no adapter knows the files. */
export class ImportReadError extends Error {
  constructor(readonly code: "unreadable" | "unrecognized") {
    super(code === "unreadable" ? "The selected files could not be read" : "Unrecognized export");
    this.name = "ImportReadError";
  }
}

/** A JSON file that did not parse; macOS puts `._name` companions that never do into its archives. */
function isBrokenJson({ file, value }: SniffedFile): boolean {
  return value === undefined && file.base.endsWith(".json") && !file.base.startsWith("._");
}

function dedupe(conversations: ImportedConversation[]): ImportedConversation[] {
  const seen = new Set<string>();
  return conversations.filter((conversation) => {
    if (seen.has(conversation.id)) return false;
    seen.add(conversation.id);
    return true;
  });
}

export function readImport(source: ImportSource): ImportBundle {
  if (source.kind === "paste") {
    const bundle = emptyBundle(source.app ?? "other");
    bundle.memories = candidatesFromItems(splitPastedList(source.text));
    return bundle;
  }
  const { files, unreadable } = readImportPaths(source.paths);
  if (files.length === 0 && unreadable > 0) throw new ImportReadError("unreadable");
  const detected = detectFormat(files);
  const readers: Partial<Record<ImportApp, typeof readChatgptExport>> = {
    chatgpt: readChatgptExport,
    claude: readClaudeExport,
    "open-webui": readOpenWebuiExport,
    librechat: readLibrechatExport,
    lmstudio: readLmstudioFolder
  };
  const read = detected.app ? readers[detected.app] : undefined;
  if (!read) throw new ImportReadError("unrecognized");
  const bundle = read(detected.files);
  bundle.skipped += unreadable + detected.files.filter(isBrokenJson).length;
  bundle.conversations = dedupe(bundle.conversations);
  for (const project of bundle.projects) project.conversations = dedupe(project.conversations);
  return bundle;
}
