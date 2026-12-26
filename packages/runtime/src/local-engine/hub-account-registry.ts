/** The one sign-in at Hugging Face of this machine's user, as a runtime uses it: it can open the browser. */

import { openInBrowser } from "../platform/open-in-browser.js";
import { HubAccount, hubSignInFile } from "./hub-account.js";

let shared: HubAccount | undefined;

export function hubAccount(): HubAccount {
  shared ??= new HubAccount({ store: hubSignInFile(), openUrl: openInBrowser });
  return shared;
}
