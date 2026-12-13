// Vitest setupFiles entry: owns cleanup for `@mokun/core/test-support` temp dirs.
// A dir created inside a test (or its beforeEach) is removed when that test
// finishes — after its own afterEach hooks. A dir created in beforeAll or at
// module scope lives until the file's afterAll.
import { afterAll, onTestFinished } from "vitest";
import { installTempDirTracker, removeTempDir } from "@mokun/core/test-support";

const fileScoped = new Set();

function isOutsideTestError(error) {
  return error instanceof Error && /can only be called inside a test/.test(error.message);
}

installTempDirTracker({
  track(dir) {
    try {
      onTestFinished(() => removeTempDir(dir));
      return;
    } catch (error) {
      if (!isOutsideTestError(error)) throw error;
    }
    fileScoped.add(dir);
  }
});

afterAll(async () => {
  const dirs = [...fileScoped];
  fileScoped.clear();
  await Promise.all(dirs.map((dir) => removeTempDir(dir)));
});
