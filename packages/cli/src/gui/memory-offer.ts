// ── Memory opt-in offer ─────────────────────────────────────────────────────
// A general chat's model that tries to save a memory while the switch is off
// triggers one question to the user. Eligibility is structural (the generic
// chat space, a chat someone attends, no answer on record); the switch itself
// is flipped through the settings pipeline so every client sees it live.
import {
  memoryOfferChoice,
  memoryOfferRequest,
  noteSuppressedError,
  type MemoryOfferVerdict
} from "@mokun/runtime";

import { existingAgentRunHub } from "./agent-runs/agent-run-hub.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { projectOf } from "./project-context.js";
import type { SessionScope } from "./session-scope.js";
import { createSettingsUpdater } from "./settings-apply.js";

type ParkQuestion = (request: ReturnType<typeof memoryOfferRequest>) => Promise<{
  answers: ReadonlyArray<{ optionId?: string }>;
} | null>;

/** Runtimes that already put the question to someone this process lifetime. */
const askedThisProcess = new WeakSet<object>();
const inFlight = new WeakMap<object, Promise<MemoryOfferVerdict>>();

/** Nobody attends an agent run: its chat started from a trigger, not from the user. */
function attendedBy(ctx: GuiRuntimeContext, sessionId: string): boolean {
  return existingAgentRunHub(ctx)?.ledger.get(sessionId) === undefined;
}

function offerEligible(ctx: GuiRuntimeContext, scope: SessionScope): boolean {
  return (
    ctx.isChatMode &&
    projectOf(ctx, scope).genericChatSpace &&
    !scope.incognito &&
    ctx.settings.chatSpaceMemoryEnabled !== true &&
    ctx.settings.chatSpaceMemoryOffered !== true &&
    !askedThisProcess.has(ctx) &&
    attendedBy(ctx, scope.sessionId)
  );
}

async function putOffer(ctx: GuiRuntimeContext, park: ParkQuestion): Promise<MemoryOfferVerdict> {
  askedThisProcess.add(ctx);
  const choice = memoryOfferChoice(await park(memoryOfferRequest()));
  // A dismissed or dropped question is no answer: the offer is not spent, only held back for this process.
  if (choice === null) return "declined";
  await createSettingsUpdater(ctx).changeSettings((current) => ({
    ...current,
    chatSpaceMemoryOffered: true,
    ...(choice === "on" ? { chatSpaceMemoryEnabled: true } : {})
  }));
  // The IPC `updateSettings` route broadcasts state after its write; so does this one.
  ctx.ipcServer?.broadcastState();
  return choice === "on" ? "enabled" : "declined";
}

/** The `offerMemory` dep of one chat; every failure reads as "not asked". */
export function memoryOfferFor(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  park: ParkQuestion
): () => Promise<MemoryOfferVerdict> {
  return async () => {
    try {
      const pending = inFlight.get(ctx);
      if (pending) return await pending;
      if (!offerEligible(ctx, scope)) return "unasked";
      const run = putOffer(ctx, park).finally(() => inFlight.delete(ctx));
      inFlight.set(ctx, run);
      return await run;
    } catch (error) {
      noteSuppressedError("memory-offer", error, "best-effort");
      return "unasked";
    }
  };
}
