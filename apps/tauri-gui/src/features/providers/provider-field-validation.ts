/**
 * Which provider field values may be saved: an address must be an http(s) URL
 * with a valid port, a custom provider needs a name. A value that fails shows
 * its problem under the field and is not saved. Pure.
 */

import { parseServerUrl } from "./custom-server.js";
import { uiText } from "../../i18n/ui-text.js";

export type FieldProblem = "url" | "port" | "name";

/**
 * The TCP port range.
 * @provenance contract
 */
const MAX_PORT = 65_535;

function isAddressKey(key: string): boolean {
  return (
    key.startsWith("map:providerBaseUrls:") || /[bB]aseUrl$/.test(key) || key === "azureEndpoint"
  );
}

/** The reason `value` cannot be saved into field `key`; null when it can (empty is "use the default"). */
export function fieldProblem(key: string, value: string): FieldProblem | null {
  const text = value.trim();
  if (key === "slotName") return text.length === 0 ? "name" : null;
  if (!isAddressKey(key) || text.length === 0) return null;
  const port =
    /^[a-z][a-z0-9+.-]*:\/\/(?:[^/?#@]*@)?(?:\[[^\]]*\]|[^/?#:]*):(\d+)(?=[/?#]|$)/i.exec(text);
  if (port) {
    const number = Number(port[1]);
    if (number < 1 || number > MAX_PORT) return "port";
  }
  return parseServerUrl(text) === null ? "url" : null;
}

/** The sentence for a problem, shown directly under the field. */
export function fieldProblemText(problem: FieldProblem): string {
  switch (problem) {
    case "url":
      return uiText("providerPane.error.url");
    case "port":
      return uiText("providerPane.error.port");
    case "name":
      return uiText("providerPane.error.name");
  }
}
