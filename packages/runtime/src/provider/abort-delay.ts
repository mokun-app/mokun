/**
 * Abort-aware delay for provider retry backoff.
 * Rejects promptly when the signal aborts instead of waiting out the full delay.
 */
export function delayMs(ms: number, abortSignal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    if (abortSignal?.aborted) {
      return Promise.reject(abortError());
    }
    return Promise.resolve();
  }
  if (abortSignal?.aborted) {
    return Promise.reject(abortError());
  }

  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);

    const onAbort = () => {
      cleanup();
      reject(abortError());
    };

    const cleanup = () => {
      clearTimeout(timer);
      abortSignal?.removeEventListener("abort", onAbort);
    };

    abortSignal?.addEventListener("abort", onAbort, { once: true });
  });
}

function abortError(): Error {
  const error = new Error("The operation was aborted");
  error.name = "AbortError";
  return error;
}
