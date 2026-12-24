/**
 * One download of a build script, tried again when the server or the line had
 * a passing fault: a release build fetches dozens of files, and one HTTP 503
 * would otherwise throw away the whole package.
 *
 * Only what can pass by itself is tried again. A missing file, a refused
 * request, an unknown host (a computer without network) and everything the
 * caller checks afterwards, such as a digest, fail at once.
 */
import { setTimeout as sleep } from "node:timers/promises";

/** Waits between the tries; a `Retry-After` of the server may ask for more, up to the last one. */
const WAITS_MS = [2_000, 8_000, 30_000];

const isPassingStatus = (status) => status === 408 || status === 429 || status >= 500;

/** `fetch` reports a broken line as a TypeError, before the answer and in the middle of its body. */
const isPassingFault = (error) =>
  error instanceof TypeError &&
  !["ENOTFOUND", "ERR_INVALID_URL"].includes(error.cause?.code ?? error.code);

function waitFor(response, fallback) {
  const asked = Number(response?.headers?.get("retry-after")) * 1000;
  return asked > fallback ? Math.min(asked, WAITS_MS.at(-1)) : fallback;
}

/**
 * Fetches `url` and returns what `read` makes of the answer. `read` belongs to
 * the try, so it starts from nothing each time (a file is written anew).
 */
export async function fetchWithRetry(
  url,
  read,
  { fetchImpl = fetch, wait = sleep, log = console.error } = {}
) {
  for (let tries = 0; ; tries += 1) {
    let response;
    let failure;
    try {
      response = await fetchImpl(url);
      if (response.ok) return await read(response);
      failure = new Error(`${url}: HTTP ${response.status}`);
      await response.body?.cancel();
      if (!isPassingStatus(response.status)) throw failure;
    } catch (error) {
      if (!isPassingFault(error)) throw error;
      failure = error;
    }
    if (tries === WAITS_MS.length) throw failure;
    const ms = waitFor(response, WAITS_MS[tries]);
    log(`[download] ${failure.message}, next try in ${Math.round(ms / 1000)} s: ${url}`);
    await wait(ms);
  }
}

export const readBytes = async (response) => Buffer.from(await response.arrayBuffer());
