/** Who listens for a change of one host object, and the call that tells them. */
export interface HostChangeSignal {
  readonly listeners: Set<() => void>;
  notify(): void;
}

const signals = new WeakMap<object, HostChangeSignal>();

/** The one change signal of `host`, created on first use. */
export function hostChangeSignal(host: object): HostChangeSignal {
  let signal = signals.get(host);
  if (!signal) {
    const listeners = new Set<() => void>();
    signal = {
      listeners,
      notify: () => {
        for (const listener of listeners) listener();
      }
    };
    signals.set(host, signal);
  }
  return signal;
}
