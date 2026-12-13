/**
 * "Compare with the running app" in the Canvas: the one state machine behind
 * the panel. Asking runs `compareMockupWithApp` (the runtime applies the
 * address policy and answers `needsConfirmation` for a host that is not this
 * computer); the user's confirmation of that host sends the request again.
 */

import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  readCompareOutcome,
  rememberAddress,
  type CompareOutcome
} from "../../domain/compare-app.js";
import type { ChatStore } from "../../application/chat-store.js";
import type { DesignDevice } from "../../domain/design-zoom.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { CanvasCompareView, type CompareStatus } from "./CanvasCompare.js";
import type { CompareAddresses } from "./compare-addresses.js";

/** One comparison the pane asks for; resolves to what it came to, never throws. */
export type CanvasCompareRun = (request: {
  address: string;
  device: Exclude<DesignDevice, "fit"> | undefined;
  confirmedHost: string | undefined;
}) => Promise<CompareOutcome>;

/** What a Canvas of a code mockup offers: the run and the project's remembered addresses. */
export interface CanvasCompare {
  run: CanvasCompareRun;
  addresses: CompareAddresses;
}

/** The IPC call behind `CanvasCompareRun`, in the displayed chat for the mockup at `ref`. */
export function compareRunner(
  chatStore: ChatStore,
  sessionId: string,
  ref: string
): CanvasCompareRun {
  return async ({ address, device, confirmedHost }) => {
    try {
      return readCompareOutcome(
        await chatStore.executeRaw(
          "compareMockupWithApp",
          {
            ref,
            url: address,
            ...(device ? { device } : {}),
            ...(confirmedHost ? { confirmedHost } : {})
          },
          { sessionId }
        )
      );
    } catch (cause) {
      return { kind: "failed", message: unknownErrorMessage(cause) };
    }
  };
}

export interface CanvasCompareControl {
  /** Opens the panel; absent while the page has no comparison to offer. */
  open: (() => void) | undefined;
  /** The panel over the page; null while it is closed. */
  panel: ReactNode | null;
}

/** `device` is the one the Canvas shows the page at; `page` the pinned page: another page starts a new comparison. */
export function useCanvasCompare(
  mode: ThemeMode,
  compare: CanvasCompare | undefined,
  device: DesignDevice,
  page: string | null
): CanvasCompareControl {
  const [shown, setShown] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [status, setStatus] = useState<CompareStatus>({ phase: "idle" });
  const [remembered, setRemembered] = useState<string[]>([]);
  // A newer request wins; an answer to an older one is dropped.
  const latest = useRef(0);
  const open = compare
    ? () => {
        void compare.addresses.read().then(setRemembered);
        setStatus({ phase: "idle" });
        setShown(page);
      }
    : undefined;
  const ask = useCallback(
    async (confirmedHost: string | undefined) => {
      if (!compare || !address.trim()) return;
      const ticket = ++latest.current;
      setStatus({ phase: "running" });
      const outcome = await compare.run({
        address: address.trim(),
        device: device === "fit" ? undefined : device,
        confirmedHost
      });
      if (ticket !== latest.current) return;
      if (outcome.kind === "needsConfirmation") {
        setStatus({ phase: "confirm", host: outcome.host });
      } else if (outcome.kind === "failed") {
        setStatus({ phase: "failed", message: outcome.message });
      } else {
        const current = rememberAddress(remembered, address);
        setRemembered(current);
        void compare.addresses.remember(address, current).then(setRemembered);
        setStatus({ phase: "done", outcome });
      }
    },
    [compare, address, device, remembered]
  );
  const close = () => {
    latest.current += 1;
    setShown(null);
  };
  const panel =
    compare && shown !== null && shown === page ? (
      <CanvasCompareView
        mode={mode}
        address={address}
        remembered={remembered}
        status={status}
        onAddress={setAddress}
        onCompare={() => void ask(undefined)}
        onConfirm={(host) => void ask(host)}
        onCancelConfirm={() => setStatus({ phase: "idle" })}
        onClose={close}
      />
    ) : null;
  return { open, panel };
}
