/**
 * The running design-system import's phase line. The app provides it once from
 * the runtime's `designSystemImportProgress`; every import button beneath
 * reads it, so it does not travel through the pickers' props.
 */

import { createContext, createElement, useContext, type JSX, type ReactNode } from "react";

const DesignImportStatusContext = createContext<string | undefined>(undefined);

export function DesignImportStatusProvider(props: {
  status: string | undefined;
  children: ReactNode;
}): JSX.Element {
  return createElement(DesignImportStatusContext.Provider, { value: props.status }, props.children);
}

export function useDesignImportStatus(): string | undefined {
  return useContext(DesignImportStatusContext);
}
