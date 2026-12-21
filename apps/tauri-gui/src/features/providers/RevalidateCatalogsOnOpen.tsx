/**
 * Opening the Providers page asks the runtime to revalidate the catalogs; the
 * runtime decides which ones, and a status change never asks again.
 */

import { useEffect } from "react";
import type { ProviderActions } from "./provider-actions.js";

export function RevalidateCatalogsOnOpen({ actions }: { actions: ProviderActions }): null {
  useEffect(() => {
    actions.revalidateCatalogs?.();
  }, [actions]);
  return null;
}
