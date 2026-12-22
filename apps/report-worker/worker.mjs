// Takes a reported answer from the phone app and sends it on as an e-mail. It stores and logs nothing.
import { MAX_BYTES, parseReport, reportMail } from "./report.mjs";

const SENDER = "meldung@report.mokun.app";
const RECIPIENT = "hello@mokun.app";

const answer = (status, headers = {}) =>
  new Response(null, { status, headers: { "cache-control": "no-store", ...headers } });

/** The body as text, or null once it is longer than a report can be; the rest is not read. */
async function readBody(request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

async function mayPass(request, env) {
  const sender = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await env.PER_SENDER.limit({ key: sender })).success) return false;
  return (await env.ALL_SENDERS.limit({ key: "all" })).success;
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/") return answer(404);
    if (request.method !== "POST") return answer(405, { allow: "POST" });
    // A web page cannot send this type to another site without asking first, and that question gets a 405.
    if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? ""))
      return answer(415);
    if (!(await mayPass(request, env))) return answer(429, { "retry-after": "60" });
    const body = await readBody(request);
    if (body === null) return answer(413);
    const report = parseReport(body);
    if (report === null) return answer(400);
    try {
      await env.MAIL.send({ to: RECIPIENT, from: SENDER, ...reportMail(report, new Date()) });
    } catch {
      // The app then tells the person that the report did not arrive.
      return answer(502);
    }
    return answer(204);
  }
};
