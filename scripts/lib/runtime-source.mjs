/**
 * Runtime source for build scripts. Plain Node type stripping does not map the runtime's `.js`
 * specifiers onto its `.ts` files, so every script loads package sources through tsx here, also
 * a module that has no sibling import yet. No build of `packages/runtime` is needed.
 */
import { register } from "tsx/esm/api";

/**
 * `load` is a literal `import()` and the result is destructured at the call, so the source scans
 * still see which names a script uses.
 */
export async function loadRuntimeSource(load) {
  const unregister = register();
  try {
    return await load();
  } finally {
    await unregister();
  }
}
