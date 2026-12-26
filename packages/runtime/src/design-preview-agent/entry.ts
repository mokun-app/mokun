/**
 * Bundle entry (`scripts/build-whiteboard-editor.mjs` → `DESIGN_PREVIEW_AGENT_BUNDLE`):
 * the runtime injects the IIFE into a design page served with `?view=design`.
 */

import { bootDesignPreviewAgent } from "./agent-boot.js";

bootDesignPreviewAgent(window);
