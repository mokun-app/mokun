import { isSkillIntermediateFile } from "../../skills/skill-output-paths.js";
import { observedWrittenFiles } from "./result-evidence.js";
import { isPreview } from "./preview-step.js";
import type {
  DeliverableKind,
  StepPhrases,
  TurnDeliverableFile
} from "../../contracts/presentation-types.js";

const EXTENSIONS_BY_KIND: Readonly<Record<DeliverableKind, string>> = {
  html: "html|htm|xhtml",
  pdf: "pdf",
  document: "docx|doc|docm|dotx|odt|rtf|pages|epub|mobi",
  presentation: "pptx|ppt|pptm|potx|odp|key",
  spreadsheet: "xlsx|xls|xlsm|xltx|ods|numbers|csv",
  image: "png|jpg|jpeg|gif|heic|heif|tiff|tif|webp|bmp|ico|avif|raw",
  archive: "zip|tar|gz|tgz|bz2|xz|7z|rar|dmg|iso"
};

const KIND_BY_EXTENSION: ReadonlyMap<string, DeliverableKind> = new Map(
  (Object.entries(EXTENSIONS_BY_KIND) as [DeliverableKind, string][]).flatMap(
    ([kind, extensions]) => extensions.split("|").map((extension) => [extension, kind] as const)
  )
);

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

/** The card kind of a file, or undefined for source, data and text a turn writes along the way. */
export function deliverableKindOf(path: string): DeliverableKind | undefined {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return dot < 0 ? undefined : KIND_BY_EXTENSION.get(name.slice(dot + 1).toLowerCase());
}

interface TurnToolMessage {
  role: string;
  toolName?: string;
  toolCallId?: string;
  isError?: boolean;
  text: string;
  modelText?: string;
  presentation?: { writtenFiles?: string[]; phrases?: StepPhrases };
  toolCalls?: ReadonlyArray<{ id: string; function: { arguments: string } }>;
}

/**
 * What a tool row's stored call and result show it wrote: how a row from before
 * `writtenFiles` covered every writer gets that field.
 */
export function observeRowWrites(message: TurnToolMessage, argumentsJson?: string): string[] {
  if (!message.toolName || message.isError || isPreview(message.presentation)) return [];
  const output = message.modelText ?? message.text;
  return observedWrittenFiles(message.toolName, argumentsJson || "{}", output) ?? [];
}

function rowWrites(message: TurnToolMessage, argumentsById: ReadonlyMap<string, string>): string[] {
  return (
    message.presentation?.writtenFiles ??
    observeRowWrites(message, argumentsById.get(message.toolCallId ?? ""))
  );
}

/**
 * The files a finished turn shows as created-file cards: what its tool rows wrote, reduced to
 * user-facing kinds without a skill's working copies. Clients render the list; they hold no
 * kind or intermediate rules and never scrape paths.
 */
export function buildDeliverableFiles(
  turnMessages: readonly TurnToolMessage[]
): TurnDeliverableFile[] | undefined {
  const argumentsById = new Map(
    turnMessages.flatMap((message) =>
      (message.toolCalls ?? []).map((call) => [call.id, call.function.arguments] as const)
    )
  );
  const byPath = new Map<string, TurnDeliverableFile>();
  for (const message of turnMessages) {
    if (message.role !== "tool" && !message.toolName) continue;
    for (const path of rowWrites(message, argumentsById)) {
      const kind = deliverableKindOf(path);
      if (!kind || isSkillIntermediateFile(path)) continue;
      byPath.set(path, { path, displayName: baseName(path), kind });
    }
  }
  if (byPath.size === 0) return undefined;
  return [...byPath.values()].sort(
    (a, b) =>
      a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }) ||
      a.path.localeCompare(b.path)
  );
}

/** The messages of the user turn a run is ending in: everything after the last user message. */
export function openTurnMessages<T extends { role: string }>(messages: readonly T[]): readonly T[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]!.role === "user") return messages.slice(i + 1);
  }
  return messages;
}
