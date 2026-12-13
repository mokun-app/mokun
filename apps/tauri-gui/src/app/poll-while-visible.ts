/**
 * Runs `tick` every `intervalMs` while the document is visible: the timer
 * rests while it is hidden, and showing it again ticks at once. Returns the
 * stop function for an effect cleanup.
 */
export function pollWhileVisible(tick: () => void, intervalMs: number): () => void {
  let timer: number | null = null;
  const stop = (): void => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
  };
  const start = (): void => {
    timer ??= window.setInterval(tick, intervalMs);
  };
  const onVisibility = (): void => {
    if (document.hidden) {
      stop();
      return;
    }
    tick();
    start();
  };
  if (!document.hidden) start();
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    stop();
  };
}
