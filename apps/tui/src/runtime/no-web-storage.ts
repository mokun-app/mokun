/**
 * The shared client code probes `localStorage`; Node's own getter prints a warning into the
 * terminal when touched. A terminal client has no web storage, so say so before anything asks.
 */
Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true });
