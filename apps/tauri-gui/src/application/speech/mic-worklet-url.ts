/**
 * The worklet bundled by Vite as its own asset and served from 'self': the CSP has no `blob:`
 * in `script-src`, and `audioWorklet.addModule` is governed by it.
 */

import workletUrl from "./mic-capture.worklet.ts?worker&url";

export default workletUrl;
