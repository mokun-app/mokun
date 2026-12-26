import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { extractUrlsAndDomains } from "./tool-result-provenance.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { hostNamedByUser } from "./user-named-hosts.js";
import { DIRECT_WRITE_READERS, type DirectTextWrite } from "./direct-write-readers.js";
import { executedWriteArguments } from "./executed-write-arguments.js";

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

/** Every (target path, written text) pair the call's arguments carry (`direct-write-readers.ts`). */
export function extractDirectTextWrites(toolCall: ProviderToolCall): DirectTextWrite[] {
  const reader = DIRECT_WRITE_READERS[toolCall.function.name];
  if (!reader) return [];
  try {
    const { name, arguments: raw } = toolCall.function;
    return reader(executedWriteArguments(toolCall), () =>
      parseNormalizedToolArguments(raw, { toolName: name })
    );
  } catch (error) {
    noteSuppressedError("direct-write-content.extractDirectTextWrites", error, "probe");
    return [];
  }
}
