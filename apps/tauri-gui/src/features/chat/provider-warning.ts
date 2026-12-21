/**
 * The default provider's reachability warning for the composer's model pill.
 * The chat column provides it once (`ProviderWarningProvider`) from the
 * runtime's `providerCatalogStatus`; every pill beneath reads it, so the text
 * does not travel through the composer's props.
 */

import { createContext, createElement, useContext, useMemo, type JSX, type ReactNode } from "react";

interface ProviderWarningValue {
  warning: string | undefined;
  /** Opens the warned provider's page in Settings. */
  open: (() => void) | undefined;
  /** Asks the runtime to revalidate the catalogs; called when a model picker opens. */
  revalidateCatalogs: (() => void) | undefined;
}

const ProviderWarningContext = createContext<ProviderWarningValue>({
  warning: undefined,
  open: undefined,
  revalidateCatalogs: undefined
});

export function ProviderWarningProvider(props: {
  warning: string | undefined;
  /** What "Open provider" does. */
  open?: (() => void) | undefined;
  revalidateCatalogs?: (() => void) | undefined;
  children: ReactNode;
}): JSX.Element {
  const value = useMemo(
    () => ({
      warning: props.warning,
      open: props.open,
      revalidateCatalogs: props.revalidateCatalogs
    }),
    [props.warning, props.open, props.revalidateCatalogs]
  );
  return createElement(ProviderWarningContext.Provider, { value }, props.children);
}

export function useProviderWarning(): string | undefined {
  return useContext(ProviderWarningContext).warning;
}

export function useProviderWarningOpen(): (() => void) | undefined {
  return useContext(ProviderWarningContext).open;
}

export function useRevalidateCatalogs(): (() => void) | undefined {
  return useContext(ProviderWarningContext).revalidateCatalogs;
}
