/**
 * The chat tool switches of a pane: the runtime's catalog says which tools are
 * on and what they cost; this holds only the flips not yet saved. A flip saves
 * the switch lists over a fresh settings record and reads the catalog again.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  readToolSwitches,
  switchingTool,
  withToolSwitches,
  type ActiveToolCatalogView,
  type ActiveToolView
} from "../../domain/active-tools.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { changeSettingsRecord, type SettingsRecordPort } from "./save-settings-patch.js";

export type ToolCatalogLoader = () => Promise<ActiveToolCatalogView | { error: string }>;

export interface ToolSwitchState {
  /** Null until the catalog loaded. */
  catalog: ActiveToolCatalogView | null;
  /** The catalog or the settings could not be read. */
  failure: string | null;
  saveError: string | null;
  /** Flips on their way to the runtime, by tool name. */
  pending: ReadonlyMap<string, boolean>;
  flip: (tools: readonly ActiveToolView[], on: boolean) => void;
}

interface Flip {
  on: boolean;
  seq: number;
}

/** The stored lists after switching `tools`, over the record as it is now. */
function switched(
  record: Record<string, unknown>,
  tools: readonly ActiveToolView[],
  on: boolean
): Record<string, unknown> {
  const lists = tools.reduce((all, tool) => switchingTool(tool, on, all), readToolSwitches(record));
  return withToolSwitches(record, lists);
}

function useCatalog(load: ToolCatalogLoader, port: SettingsRecordPort, ready: boolean) {
  const [catalog, setCatalog] = useState<ActiveToolCatalogView | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { load: loadSettings } = port;
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void Promise.all([load(), loadSettings()])
      .then(([loaded, record]) => {
        if (cancelled) return;
        // Without the stored record a switch has nothing to save over.
        if (!record) return setFailure(uiText("settings.generic.noRecord"));
        if ("error" in loaded) return setFailure(loaded.error);
        setCatalog(loaded);
        setFailure(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailure(unknownErrorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [load, loadSettings, ready]);
  return { catalog, setCatalog, failure };
}

export function useToolSwitches(
  load: ToolCatalogLoader,
  port: SettingsRecordPort,
  ready = true
): ToolSwitchState {
  const { catalog, setCatalog, failure } = useCatalog(load, port, ready);
  const [flips, setFlips] = useState<ReadonlyMap<string, Flip>>(new Map());
  const [saveError, setSaveError] = useState<string | null>(null);
  const writes = useRef<Promise<void>>(Promise.resolve());
  const count = useRef(0);
  const { load: loadSettings, save } = port;

  const flip = useCallback(
    (tools: readonly ActiveToolView[], on: boolean): void => {
      const seq = (count.current += 1);
      const names = tools.map((tool) => tool.name);
      setFlips((prev) => new Map([...prev, ...names.map((name) => [name, { on, seq }] as const)]));
      setSaveError(null);
      // The next flip waits, so an older catalog never lands after a newer one.
      writes.current = writes.current.then(async () => {
        try {
          await changeSettingsRecord({ load: loadSettings, save }, (record) =>
            switched(record, tools, on)
          );
          const loaded = await load();
          if ("error" in loaded) setSaveError(loaded.error);
          else setCatalog(loaded);
        } catch (err: unknown) {
          setSaveError(unknownErrorMessage(err));
        }
        // A later flip of the same tool stays pending until its own save.
        setFlips((prev) => new Map([...prev].filter(([, entry]) => entry.seq !== seq)));
      });
    },
    [load, loadSettings, save, setCatalog]
  );

  const pending = new Map([...flips].map(([name, entry]) => [name, entry.on]));
  return { catalog, failure, saveError, pending, flip };
}
