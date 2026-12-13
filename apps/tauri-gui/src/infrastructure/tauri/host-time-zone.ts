/**
 * The IANA zone this client is in, for the shell to send as `X-Mokun-Time-Zone`
 * on every runtime request (`src-tauri/src/host_time_zone.rs`): the runtime
 * schedules in the zone the local client reports.
 */

import { invoke } from "@tauri-apps/api/core";

/** The webview's zone, or undefined when the platform names none. */
export function readHostTimeZone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === "string" && zone.trim() !== "" ? zone : undefined;
  } catch {
    return undefined;
  }
}

/** Hands a changed zone to the shell; resolves to whether it kept it. */
export async function setHostTimeZone(zone: string): Promise<boolean> {
  return (await invoke<unknown>("set_host_time_zone", { timeZone: zone })) === true;
}
