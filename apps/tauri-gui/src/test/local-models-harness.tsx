/** `useLocalModels` around a view, with nothing saved unless a test asks for it. */

import type { JSX } from "react";
import type { LocalEngineStatus } from "@mokun/runtime/ipc/browser";
import type { LocalModelActions } from "../features/local-models/local-model-actions.js";
import { useLocalModels, type LocalModels } from "../features/local-models/use-local-models.js";
import { engineOff } from "./fixtures/local-models.js";

const ports = {
  settings: { load: async () => ({}), save: async () => undefined },
  syncToRuntime: async () => undefined,
  chooseModel: async () => true
};
const nothing = (): void => undefined;

export function WithLocalModels({
  actions,
  status = engineOff,
  children
}: {
  actions: LocalModelActions;
  status?: LocalEngineStatus;
  children: (local: LocalModels) => JSX.Element;
}): JSX.Element {
  const local = useLocalModels({
    status,
    actions,
    ports,
    inUse: null,
    active: true,
    onSettingsChanged: nothing
  });
  return children(local);
}
