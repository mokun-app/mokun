// `mokun exec` keeps stderr for what the caller has to read: boot and server
// log lines are held back and shown only when the run fails.

/** The latest held writes a failed run prints. @provenance cap */
const KEPT_WRITES = 40;

export interface ExecStderr {
  /** A line the caller reads in any case. */
  say(line: string): void;
  /** Gives stderr back; a failed run first gets the log lines it held. */
  release(failed: boolean): void;
}

export function captureStderr(
  verbose: boolean,
  stream: NodeJS.WriteStream = process.stderr
): ExecStderr {
  const write = stream.write;
  const out = (text: string): void => void write.call(stream, text);
  const say = (line: string): void => out(`${line}\n`);
  if (verbose) return { say, release: () => {} };
  const held: string[] = [];
  stream.write = (chunk: string | Uint8Array, ...rest: unknown[]) => {
    held.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8"));
    if (held.length > KEPT_WRITES) held.shift();
    const done = rest.at(-1);
    if (typeof done === "function") (done as () => void)();
    return true;
  };
  let released = false;
  const release = (failed: boolean): void => {
    if (released) return;
    released = true;
    process.removeListener("exit", onExit);
    stream.write = write;
    if (failed) out(held.join(""));
  };
  // A crash guard can end the process mid-run.
  const onExit = (code: number): void => release(code !== 0);
  process.once("exit", onExit);
  return { say, release };
}
