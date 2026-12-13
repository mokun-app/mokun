import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { extractUrlsAndDomains } from "./tool-result-provenance.js";
import { hostNamedByUser } from "./user-named-hosts.js";

export interface DirectTextWrite {
  path: string;
  content: string;
  /** The text an edit replaces; absent for a write that adds `content` as new text. */
  replaces?: string;
}

/**
 * The text a write introduces, as provenance judges it: the lines of an edit's
 * new text that its replaced text did not already hold came from the model,
 * the rest from the file itself; URLs of hosts the user named are the user's.
 */
export function judgedWriteText(write: DirectTextWrite, namedHosts: ReadonlySet<string>): string {
  let text = write.content;
  if (write.replaces !== undefined) {
    const carried = new Set(write.replaces.split("\n").map((line) => line.trim()));
    text = text
      .split("\n")
      .filter((line) => !carried.has(line.trim()))
      .join("\n");
  }
  if (namedHosts.size === 0) return text;
  for (const url of extractUrlsAndDomains(text).urls) {
    if (hostNamedByUser(urlHost(url), namedHosts)) text = text.split(url).join(" ");
  }
  return text;
}

function urlHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch (error) {
    noteSuppressedError("direct-write-content.urlHost", error, "probe");
    return "";
  }
}

export function extractDirectTextWrites(toolCall: ProviderToolCall): DirectTextWrite[] {
  try {
    const args = parseNormalizedToolArguments(toolCall.function.arguments, {
      toolName: toolCall.function.name
    });
    switch (toolCall.function.name) {
      case "workspace_create":
      case "workspace_append":
        return typeof args.path === "string" && typeof args.content === "string"
          ? [{ path: args.path, content: args.content }]
          : [];
      case "workspace_replace": {
        const path = typeof args.path === "string" ? args.path : "";
        const writes: DirectTextWrite[] = [];
        if (path && typeof args.new_string === "string") {
          writes.push({
            path,
            content: args.new_string,
            ...(typeof args.old_string === "string" ? { replaces: args.old_string } : {})
          });
        }
        if (path && Array.isArray(args.edits)) {
          for (const edit of args.edits) {
            if (
              edit &&
              typeof edit === "object" &&
              typeof (edit as { new_string?: unknown }).new_string === "string"
            ) {
              const old = (edit as { old_string?: unknown }).old_string;
              writes.push({
                path,
                content: (edit as { new_string: string }).new_string,
                ...(typeof old === "string" ? { replaces: old } : {})
              });
            }
          }
        }
        return writes;
      }
      case "workspace_replace_symbol":
        return typeof args.path === "string" && typeof args.text === "string"
          ? [{ path: args.path, content: args.text }]
          : [];
      case "workspace_edit_anchored":
        if (!Array.isArray(args.files)) return [];
        return args.files.flatMap((file) => {
          if (
            !file ||
            typeof file !== "object" ||
            typeof (file as { path?: unknown }).path !== "string"
          )
            return [];
          const filePath = (file as { path: string }).path;
          const edits = Array.isArray((file as { edits?: unknown }).edits)
            ? (file as { edits: unknown[] }).edits
            : [];
          return edits.flatMap((edit) =>
            edit &&
            typeof edit === "object" &&
            typeof (edit as { text?: unknown }).text === "string"
              ? [{ path: filePath, content: (edit as { text: string }).text }]
              : []
          );
        });
      default:
        return [];
    }
  } catch (error) {
    noteSuppressedError("direct-write-content.extractDirectTextWrites", error, "probe");
    return [];
  }
}
