import React from "react";
import { createRoot } from "react-dom/client";
import { AppRoot, unavailableTransport } from "./app/App.js";
import { createTauriTransport, isTauriRuntime } from "./infrastructure/tauri/tauri-transport.js";
import { applyDocumentLanguage } from "./i18n/document-language.js";
import { activeUiLocale } from "./i18n/ui-text.js";
import { onboardingModeFor } from "./application/onboarding-store.js";
import { getLaunchFlags } from "./infrastructure/tauri/desktop-bridge.js";
import { guardPageDefaults } from "./features/shell/page-defaults.js";
import { ViewErrorBoundary } from "./ui/primitives/lazy-pane.js";
import { prefersDarkNow } from "./application/app-shell-store.js";
import "./ui/theme/globals.css";
import "./ui/theme/light.css";
import "./ui/theme/dark.css";

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing #root element");
}

// The language is fixed for a launch (`i18n/ui-locales.ts`), so the document
// takes it once, before the first paint of any text.
applyDocumentLanguage(document.documentElement, activeUiLocale);

// Inside the Tauri shell the native bridge owns HTTP/WS transport; anywhere
// else (browser dev, component tests) the honest unavailable transport keeps
// the UI disconnected instead of faking a backend. The `?parity=1` dev flag
// boots the scripted capture harness (dev-only dynamic import) so the
// visual-parity harness can drive every surface unattended.
const params = new URLSearchParams(window.location.search);
if (params.has("parity")) {
  void import("./test/parity-boot.js").then(({ bootParitySession }) => bootParitySession(rootEl));
} else {
  const native = isTauriRuntime();
  const transport = native ? createTauriTransport() : unavailableTransport();
  // The window is a desktop app's: no browser page menu, no page reload. A
  // browser dev tab keeps both for its developer.
  if (native) guardPageDefaults(document);
  // `--onboarding` / `MOKUN_ONBOARDING` come from native code; `?onboarding=1` from the dev URL.
  void (
    native
      ? getLaunchFlags().catch(() => ({ onboarding: false }))
      : Promise.resolve({ onboarding: false })
  ).then((flags) => {
    const onboardingMode = onboardingModeFor(window.location.search, flags.onboarding);
    createRoot(rootEl).render(
      <React.StrictMode>
        <ViewErrorBoundary mode={prefersDarkNow() ? "dark" : "light"}>
          <AppRoot transport={transport} onboardingMode={onboardingMode} />
        </ViewErrorBoundary>
      </React.StrictMode>
    );
  });
}
