/**
 * React subscription for live chat appearance prefs (font / reveal / density).
 */

import { useSyncExternalStore } from "react";
import {
  getChatAppearancePrefs,
  subscribeChatAppearancePrefs,
  type ChatAppearancePrefs
} from "./chat-appearance-prefs.js";

export function useChatAppearancePrefs(): ChatAppearancePrefs {
  return useSyncExternalStore(
    subscribeChatAppearancePrefs,
    getChatAppearancePrefs,
    getChatAppearancePrefs
  );
}
