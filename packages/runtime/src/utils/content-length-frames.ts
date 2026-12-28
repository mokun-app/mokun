/**
 * The message framing language servers and debug adapters share: a
 * `Content-Length` header, an empty line, then that many bytes of JSON.
 */

const HEADER_END = "\r\n\r\n";

export function encodeFrame(message: unknown): string {
  const body = JSON.stringify(message);
  return `Content-Length: ${Buffer.byteLength(body, "utf8")}${HEADER_END}${body}`;
}

/** Turns received bytes back into message bodies, however the peer cut them. */
export class FrameReader {
  /** Received bytes not yet parsed; joined once a whole frame has arrived. */
  private chunks: Buffer[] = [];
  private buffered = 0;
  /** Bytes the frame being received needs in total; 0 while its header is incomplete. */
  private frameBytesNeeded = 0;

  constructor(private readonly onBody: (body: string) => void) {}

  push(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.buffered += chunk.length;
    if (this.buffered >= this.frameBytesNeeded) this.drain();
  }

  private drain(): void {
    let buffer = this.chunks.length === 1 ? this.chunks[0]! : Buffer.concat(this.chunks);
    const bodies: string[] = [];
    while (true) {
      const headerEnd = buffer.indexOf(HEADER_END);
      if (headerEnd < 0) {
        this.frameBytesNeeded = 0;
        break;
      }
      const header = buffer.subarray(0, headerEnd).toString("utf8");
      const bodyStart = headerEnd + HEADER_END.length;
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match?.[1]) {
        buffer = buffer.subarray(bodyStart);
        continue;
      }
      const bodyEnd = bodyStart + Number.parseInt(match[1], 10);
      if (buffer.length < bodyEnd) {
        this.frameBytesNeeded = bodyEnd;
        break;
      }
      bodies.push(buffer.subarray(bodyStart, bodyEnd).toString("utf8"));
      buffer = buffer.subarray(bodyEnd);
    }
    this.chunks = buffer.length > 0 ? [buffer] : [];
    this.buffered = buffer.length;
    for (const body of bodies) this.onBody(body);
  }
}
