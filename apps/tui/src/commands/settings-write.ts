/**
 * `updateSettings` takes the whole settings object: a key it lacks is removed. A change is
 * therefore read, applied and written back in one place, on the values as the runtime sent them.
 */

import type { App } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { isRecord } from "./values.js";

export async function changeSettings(
  app: App,
  change: (current: Record<string, unknown>) => Record<string, unknown>
): Promise<void> {
  const current = original(await app.call("getSettings"));
  if (!isRecord(current)) throw new Error("The runtime sent no settings");
  await app.call("updateSettings", { settings: change(current) });
}
