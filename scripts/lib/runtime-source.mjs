/**
 * Runtime source for build scripts. Plain Node type stripping does not map the runtime's `.js`
 * specifiers onto its `.ts` files, so a module with sibling imports is loaded through tsx.
 * No build of `packages/runtime` is needed.
 */
import { register } from "tsx/esm/api";

/** `load` is a literal `import()`, so the source scans still see which names a script uses. */
export async function loadRuntimeSource(load) {
  const unregister = register();
  try {
    return await load();
  } finally {
    await unregister();
  }
}
