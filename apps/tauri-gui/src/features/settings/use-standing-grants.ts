/** The list "Always allowed" of one level: what is shown, added and taken back. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { showToast } from "../../application/toast-store.js";
import {
  isRestorable,
  type StandingGrant,
  type StandingGrants
} from "../../domain/standing-grants.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { StandingGrantsActions } from "./shell-security-port.js";

export interface StandingGrantsState {
  loaded: boolean;
  /** The user's own entries; what Mokun ships allowed is a line of its own. */
  own: StandingGrant[];
  shipped: StandingGrant[];
  everywhere: number;
  failure: string | null;
  allow: (prefixes: readonly string[]) => void;
  /** Undone from the toast where adding the entries again restores them. */
  revoke: (grants: readonly StandingGrant[]) => void;
}

export function useStandingGrants(
  actions: StandingGrantsActions,
  version: number
): StandingGrantsState {
  const [list, setList] = useState<StandingGrants | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const changes = useRef<Promise<void>>(Promise.resolve());

  /** One change after another: each answer is the whole list. */
  const enqueue = useCallback((work: () => Promise<void>, failed: (error: string) => string) => {
    changes.current = changes.current.then(async () => {
      try {
        await work();
        setFailure(null);
      } catch (error) {
        setFailure(failed(unknownErrorMessage(error)));
      }
    });
  }, []);

  useEffect(() => {
    enqueue(
      async () => setList(await actions.load()),
      (error) => uiText("shellSecurity.grants.loadFailed", { error })
    );
  }, [actions, enqueue, version]);

  const allow = useCallback(
    (prefixes: readonly string[]) =>
      enqueue(
        async () => {
          await actions.allowCommands(prefixes);
          setList(await actions.load());
        },
        (error) => uiText("shellSecurity.grants.addFailed", { error })
      ),
    [actions, enqueue]
  );

  const revoke = useCallback(
    (grants: readonly StandingGrant[]) => {
      if (grants.length === 0) return;
      enqueue(
        async () => {
          setList(await actions.revoke(grants));
          const undo = {
            title: uiText("shellSecurity.grants.undo"),
            run: () => allow(grants.map((grant) => grant.value))
          };
          showToast(uiText("shellSecurity.grants.removed", { count: grants.length }), {
            isError: false,
            ...(grants.every(isRestorable) ? { action: undo } : {})
          });
        },
        (error) => uiText("shellSecurity.grants.removeFailed", { error })
      );
    },
    [actions, allow, enqueue]
  );

  const own = useMemo(() => list?.grants.filter((grant) => !grant.shipped) ?? [], [list]);
  const shipped = useMemo(() => list?.grants.filter((grant) => grant.shipped) ?? [], [list]);
  return {
    loaded: list !== null,
    own,
    shipped,
    everywhere: list?.everywhere ?? 0,
    failure,
    allow,
    revoke
  };
}
