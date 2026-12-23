/**
 * The proper name and the logo of an account on Hugging Face. Asked once and
 * kept on disk, so a model on this computer shows its maker offline as well.
 */

import { hubStore } from "../models/huggingface-model-store.js";
import { faviconDataUrl } from "../tools/browser-pane/browser-pane-favicon-image.js";
import { readCapped } from "../utils/guarded-fetch.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asNonEmptyString, asRecord } from "../utils/unknown-record.js";
import type { HubFetch } from "./hub-library.js";

export interface HubMaker {
  /** The account, as it stands before the `/` of a repository. */
  id: string;
  name: string;
  /** A small picture as a `data:` URL. */
  logo?: string;
}

const HUB = "https://huggingface.co";
/** Where the hub keeps the pictures of accounts. */
const PICTURES = "https://cdn-avatars.huggingface.co/";
const ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** The hub serves them at 200 pixels, some 3 to 30 kB.
 * @provenance cap */
const MAX_LOGO_BYTES = 64 * 1024;
/** @provenance cap */
const TIMEOUT_MS = 10_000;
/** More than one screen of results names.
 * @provenance cap */
const MAX_ASKED = 60;

const store = hubStore<HubMaker>("hub-makers", (value) => {
  const row = asRecord(value);
  return !!asNonEmptyString(row?.id) && !!asNonEmptyString(row?.name);
});
const asking = new Map<string, Promise<HubMaker | undefined>>();

const get = (fetchImpl: HubFetch, url: string) =>
  fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });

/** Organizations and people are two lists on the hub. */
async function accountOf(
  id: string,
  fetchImpl: HubFetch
): Promise<Record<string, unknown> | undefined> {
  for (const kind of ["organizations", "users"]) {
    const response = await get(fetchImpl, `${HUB}/api/${kind}/${id}/overview`);
    if (response.ok) return asRecord(await response.json());
    await response.body?.cancel();
    if (response.status !== 404) throw new Error(`Hugging Face answered ${response.status}`);
  }
  return undefined;
}

async function logoAt(url: string, fetchImpl: HubFetch): Promise<string | undefined> {
  if (!url.startsWith(PICTURES)) return undefined;
  const response = await get(fetchImpl, url);
  if (!response.ok) {
    await response.body?.cancel();
    return undefined;
  }
  const bytes = await readCapped(response, MAX_LOGO_BYTES);
  return (bytes && faviconDataUrl(bytes, MAX_LOGO_BYTES)) ?? undefined;
}

async function askFor(id: string, fetchImpl: HubFetch): Promise<HubMaker | undefined> {
  const known = store.get(id);
  if (known?.fresh) return known.value;
  try {
    const account = await accountOf(id, fetchImpl);
    const picture = asNonEmptyString(account?.avatarUrl);
    const logo = picture ? await logoAt(picture, fetchImpl) : undefined;
    const maker = {
      id,
      name: asNonEmptyString(account?.fullname) ?? id,
      ...(logo ? { logo } : {})
    };
    await store.put(id, maker);
    return maker;
  } catch (error) {
    noteSuppressedError("hub-makers.ask", error, "best-effort");
    return known?.value;
  }
}

/** Those that are known or answer; an account that does not is left out. */
export async function hubMakers(
  ids: readonly string[],
  fetchImpl: HubFetch = fetch
): Promise<HubMaker[]> {
  const wanted = [...new Set(ids)].filter((id) => ACCOUNT.test(id)).slice(0, MAX_ASKED);
  const makers = await Promise.all(
    wanted.map((id) => {
      const answer = asking.get(id) ?? askFor(id, fetchImpl).finally(() => asking.delete(id));
      asking.set(id, answer);
      return answer;
    })
  );
  return makers.filter((maker) => maker !== undefined);
}
