/** The runtime's frame long-poll body: UInt32 BE head length · JSON head · image bytes. */
export function frameBody(head: unknown, image: number[]): ArrayBuffer {
  const json = new TextEncoder().encode(JSON.stringify(head));
  const body = new Uint8Array(4 + json.length + image.length);
  new DataView(body.buffer).setUint32(0, json.length);
  body.set(json, 4);
  body.set(image, 4 + json.length);
  return body.buffer;
}
