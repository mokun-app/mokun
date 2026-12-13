/** The `--port` value of `gui run`: a whole TCP port, `0` meaning "any free port". */
export function parseListenPort(raw: string): number {
  const text = raw.trim();
  const port = /^\d{1,5}$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isInteger(port) || port > 65535) {
    throw new Error(`--port must be a whole number from 0 to 65535 (got "${raw}")`);
  }
  return port;
}
