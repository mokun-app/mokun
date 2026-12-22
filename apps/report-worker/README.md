# Answer reports

A Cloudflare Worker at `report.mokun.app`. The Android app posts a reported answer to it
(`contracts/answer-report.json`), and it sends the report on as an e-mail to `hello@mokun.app`.
It keeps no copy and writes no log.

- `report.mjs`: what is accepted, and the text of the e-mail.
- `worker.mjs`: the request handling and the rate limits.
- `wrangler.toml`: domain, mail binding, limits.

Tests: `npx vitest run scripts/report-worker.test.mjs`.

## Setting it up once

1. In the Cloudflare dashboard under Email Service, add `hello@mokun.app` as a destination address and
   confirm the e-mail Cloudflare sends.
2. Under Email Sending, add the domain `report.mokun.app`. Do **not** switch on Email Routing for
   `mokun.app`: it needs the domain's MX records, which belong to the mailbox provider.
3. From the repository root: `npx wrangler@4 deploy --config apps/report-worker/wrangler.toml`. The
   first run opens the browser to sign in.

## Checking it

```sh
curl -i https://report.mokun.app/ -H 'content-type: application/json' \
  -d '{"reason":"other","model":"example-model","app":"Android 0.0.0","locale":"en","note":"Test"}'
```

`204` means the e-mail was handed over; `502` means Cloudflare refused to send it (steps 1 and 2).
