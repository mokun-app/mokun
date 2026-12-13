/**
 * The Code start view's greeting line, picked once per mount: the stored name
 * (this computer's copy; there is no runtime yet) greets by time of day, and
 * `unnamed` stands in when no name is set.
 */

import { useMemo } from "react";
import { readCachedPreferredName } from "../../application/preferred-name-cache.js";
import { readCodeWorkspace } from "../../application/workspace-store.js";
import {
  greetingSurfaceFor,
  pickStartGreeting,
  pickWelcomeGreeting,
  type GreetingSurface
} from "./welcome-greetings.js";

export function useStartGreeting(unnamed: string): string {
  const name = useMemo(readCachedPreferredName, []);
  return useMemo(() => (name === "" ? unnamed : pickStartGreeting(name)), [name, unnamed]);
}

/** The line above an empty conversation, picked once while it stays empty: a stored name greets by time of day, else the surface's playful pool. */
export function useConversationGreeting(surface: GreetingSurface): string {
  const name = useMemo(readCachedPreferredName, []);
  return useMemo(() => pickStartGreeting(name, new Date(), surface), [name, surface]);
}

/** The cold-launch greeting, picked once per mount: coder lines only once a Code folder has been opened. */
export function useWelcomeGreeting(): string {
  return useMemo(
    () => pickWelcomeGreeting(new Date(), greetingSurfaceFor(readCodeWorkspace() !== null)),
    []
  );
}
