/**
 * Runs the tasks of one key strictly one after another (a read-modify-write on
 * one file must not interleave with another). Tasks of different keys run
 * concurrently; a failed task never blocks the next.
 */

const tails = new Map<string, Promise<void>>();

export function runSerialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (tails.get(key) ?? Promise.resolve()).then(task);
  const tail = run.then(
    () => undefined,
    () => undefined
  );
  tails.set(key, tail);
  void tail.then(() => {
    if (tails.get(key) === tail) tails.delete(key);
  });
  return run;
}
