# clot-share

The server behind pack codes: one Cloudflare Worker and one KV namespace. A code such as `AS2-6BF` stands for one
`.mrpack` of at most 1 MB (1,048,576 bytes) for 7 days. The Worker never unpacks the archive and has no dependencies.

| Request | Answer |
|---|---|
| `POST /v1/packs`, body = the archive, `content-type: application/x-modrinth-modpack+zip` | 201 `{"code","key","expires"}` |
| `GET /v1/packs/CODE` | 200, the archive |
| `DELETE /v1/packs/CODE`, `authorization: Bearer <key>` | 204 |

An upload that takes over 2 minutes is refused with `bad_request`.

Errors are `{"error": "..."}`: `bad_request` 400 (405 for a wrong method), `bad_code` 400, `forbidden` 403, `missing` 404,
`too_big` 413, `slow_down` 429 with `retry-after`, `full` 503. When the whole Worker is over its daily limit, Cloudflare
answers itself with an HTML page (error 1027), so a client must also expect errors that are not JSON.

`full` also covers any unexpected failure, such as a KV outage. The real message is not stored; to see it, run
`npx wrangler@4.177.0 tail` while it happens.

## Deploy

Written and tested with Wrangler 4.177.0. Run in this directory:

1. `npx wrangler@4.177.0 login`
2. `npx wrangler@4.177.0 kv namespace create PACKS`, then put the printed id in `wrangler.jsonc`.
3. If another Worker of the account has a rate limiter with `namespace_id` 1001 or 1002, change those numbers.
4. `npx wrangler@4.177.0 deploy` prints the address to put in Clot.

## Remove one entry by hand

Upper case, no dash:

    npx wrangler@4.177.0 kv key delete --binding PACKS --remote AS26BF

`kv key list --binding PACKS --remote` shows every live code with its expiry. A removed pack can still be served for a
minute or so where it was read recently.

## Free plan limits

Checked in the Cloudflare docs on 2026-12-25. Daily limits reset at 00:00 UTC; past a limit KV refuses, it does not bill.

- KV: 1 GB in total (about 1,000 full-size packs), 1,000 writes, 1,000 deletes and 100,000 reads a day. Creating a code
  costs one write and at least one read.
- Worker: 100,000 requests a day, 10 ms of CPU time each.
- One address may make 3 codes and send 10 reads or deletes a minute (one IPv6 /64 counts as one address). Cloudflare
  counts this per location and approximately, so it slows abuse down but does not stop it: one address can fill the
  storage in about 6 hours. `full` then lasts until entries expire or are removed by hand.

## What KV does not promise

- **A new code can answer `missing` for a minute or more**, and a deleted one can still work that long.
  KV caches "no such key" too, so asking for a code too early makes that place wait longer. Where the code was made it
  usually works at once, but KV does not promise that.
- **Not overwriting a live code is best effort.** The Worker looks a code up before using it, but KV has no "create only
  if absent". Two creates that draw the same code within about a minute can both succeed, and the last write wins. There
  are 32^6 (about 1.07 billion) codes, so with 1,000 live ones a single draw hits any of them about once in a million.
  A strict guarantee needs a Durable Object.

## Privacy

The address of a visitor is only passed to the rate limiter; the Worker does not store or log it. Workers Logs and traces
are off in `wrangler.jsonc` for this reason, so keep them off. `npx wrangler@4.177.0 tail` shows live requests, addresses
included, to whoever runs it. Cloudflare itself sees them as for any site. Of the delete key only a SHA-256 is kept.
Codes are not passwords: anyone who guesses one can read the pack.

## Test

Nothing here touches an account. In one terminal `npx wrangler@4.177.0 dev --local --port 8787`, in another (Node 22):

    SHARE_URL=http://127.0.0.1:8787 node --test worker_test.mjs
