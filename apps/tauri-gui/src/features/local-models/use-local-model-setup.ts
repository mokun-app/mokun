/**
 * Customizing one local model: the choices being tried, what the runtime says
 * they come to, and the other versions of the model.
 */

import { useEffect, useState } from "react";
import type {
  LocalModelChoices,
  LocalModelSetup,
  LocalVersionRow
} from "@mokun/runtime/ipc/browser";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import type { LocalModelActions } from "./local-model-actions.js";

/** A slider being dragged asks once it rests. @provenance design */
const REST_MS = 150;

export interface LocalModelSetupState {
  /** What the choices come to; the last answer stays until the next one is there. */
  setup: LocalModelSetup | null;
  error: string | null;
  choices: LocalModelChoices;
  /** Changes some choices; `undefined` makes one automatic again. */
  choose: (change: { [K in keyof LocalModelChoices]?: LocalModelChoices[K] | undefined }) => void;
  /** The versions that run here; empty until measured, and where Hugging Face cannot be reached. */
  versions: LocalVersionRow[];
  readingVersions: boolean;
  /** A version to download instead of the one that is here. */
  other: LocalVersionRow | null;
  chooseVersion: (version: LocalVersionRow) => void;
  changed: boolean;
  discard: () => void;
  /** The choices on screen are the saved ones now. */
  noteSaved: () => void;
}

const same = (a: LocalModelChoices, b: LocalModelChoices): boolean =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

function useVersions(read: LocalModelActions["versions"], setup: LocalModelSetup | null) {
  const [versions, setVersions] = useState<LocalVersionRow[]>([]);
  const [reading, setReading] = useState(true);
  const repo = setup?.repo;
  const own = setup?.version;
  useEffect(() => {
    if (!repo) return;
    let cancelled = false;
    void read(repo, true)
      .then(
        (answer) => {
          if (cancelled || answer.gated) return;
          const fitting = answer.versions.filter(
            (row) => row.version === own || (row.main && row.fit !== "tooLarge")
          );
          setVersions(fitting.sort((a, b) => a.downloadBytes - b.downloadBytes));
        },
        // Without Hugging Face the model that is here can still be customized.
        () => undefined
      )
      .finally(() => {
        if (!cancelled) setReading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [read, repo, own]);
  return { versions, reading };
}

export function useLocalModelSetup(
  actions: Pick<LocalModelActions, "setup" | "versions">,
  id: string
): LocalModelSetupState {
  const [setup, setSetup] = useState<LocalModelSetup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<LocalModelChoices>({});
  const [choices, setChoices] = useState<LocalModelChoices>({});
  const [other, setOther] = useState<LocalVersionRow | null>(null);
  const { versions, reading } = useVersions(actions.versions, setup);

  useEffect(() => {
    let cancelled = false;
    actions.setup(id).then(
      (answer) => {
        if (cancelled) return;
        setSaved(answer.choices);
        setChoices(answer.choices);
        setSetup(answer);
      },
      (cause: unknown) => {
        if (!cancelled) setError(unknownErrorMessage(cause));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [actions, id]);

  const opened = setup !== null;
  useEffect(() => {
    if (!opened) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      actions.setup(id, choices, other?.downloadBytes).then(
        (answer) => {
          if (!cancelled) setSetup(answer);
        },
        // The page keeps the last answer; applying says what is wrong.
        () => undefined
      );
    }, REST_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [actions, id, opened, choices, other]);

  return {
    setup,
    error,
    choices,
    choose: (change) =>
      setChoices(
        (current) =>
          Object.fromEntries(
            Object.entries({ ...current, ...change }).filter(([, value]) => value !== undefined)
          ) as LocalModelChoices
      ),
    versions,
    readingVersions: reading,
    other,
    chooseVersion: (version) => setOther(version.version === setup?.version ? null : version),
    changed: other !== null || !same(choices, saved),
    discard: () => {
      setChoices(saved);
      setOther(null);
    },
    noteSaved: () => {
      setSaved(choices);
      setOther(null);
    }
  };
}
