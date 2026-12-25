// Needs a local server (see README.md): SHARE_URL=http://127.0.0.1:8787 node --test worker_test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./worker.mjs";

const { hostname } = new URL(process.env.SHARE_URL);
assert.ok(["127.0.0.1", "localhost"].includes(hostname), "local servers only");
const base = `${process.env.SHARE_URL}/v1/packs`;
const type = "application/x-modrinth-modpack+zip";
const MB = 1024 * 1024;

// Locally the address header is ours to set, so every test gets a rate limit of its own.
let last = 0;
const run = Math.floor(Math.random() * 0xffff).toString(16);
const visitor = () => ({ "cf-connecting-ip": `2001:db8:${run}:${(++last).toString(16)}::1` });

const post = (body, headers = visitor()) =>
  fetch(base, { method: "POST", body, duplex: "half", headers: { "content-type": type, ...headers } });

async function expectError(response, status, error) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.deepEqual(await response.json(), { error });
}

function chunked(size, chunk = 65536) {
  let left = size;
  return new ReadableStream({
    pull(controller) {
      if (left === 0) return controller.close();
      const part = Math.min(left, chunk);
      left -= part;
      controller.enqueue(new Uint8Array(part));
    },
  });
}

test("create, read, refuse a wrong key, delete", async () => {
  const from = visitor();
  const pack = crypto.getRandomValues(new Uint8Array(50_000));
  const made = await post(pack, from);
  assert.equal(made.status, 201);
  const { code, key, expires } = await made.json();
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{6}$/);
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.match(expires, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  assert.ok(Math.abs(Date.parse(expires) - Date.now() - 7 * 86400_000) < 60_000);

  const typed = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase().replaceAll("0", "o").replaceAll("1", "l");
  const got = await fetch(`${base}/${typed}`, { headers: from });
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), type);
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), pack);

  const remove = (authorization) =>
    fetch(`${base}/${code}`, { method: "DELETE", headers: { ...from, ...(authorization && { authorization }) } });
  await expectError(await remove(), 403, "forbidden");
  await expectError(await remove("Bearer short"), 403, "forbidden");
  await expectError(await remove(`Bearer ${"0".repeat(64)}`), 403, "forbidden");
  assert.equal((await remove(`Bearer ${key}`)).status, 204);
  await expectError(await fetch(`${base}/${code}`, { headers: from }), 404, "missing");
  await expectError(await remove(`Bearer ${key}`), 404, "missing");
});

test("the size cap holds with and without content-length", async () => {
  assert.equal((await post(new Uint8Array(MB))).status, 201);
  assert.equal((await post(chunked(MB))).status, 201);
  await expectError(await post(new Uint8Array(MB + 1)), 413, "too_big");
  await expectError(await post(chunked(MB + 1)), 413, "too_big");
});

test("bad requests, codes, paths and methods", async () => {
  await expectError(await post(new Uint8Array(0)), 400, "bad_request");
  await expectError(await post("x", { ...visitor(), "content-type": "text/plain" }), 400, "bad_request");
  for (const code of ["ABC", "ABCDEFG", "ABCDEU", "%2e%2e%2fA", "ABC%20EF", "------"]) {
    await expectError(await fetch(`${base}/${code}`, { headers: visitor() }), 400, "bad_code");
  }
  await expectError(await fetch(`${base}/ZZZZZZ`, { headers: visitor() }), 404, "missing");
  for (const path of ["/", "/v1", "/v1/packs/", "/v1/packs/AS26BF/x"]) {
    await expectError(await fetch(process.env.SHARE_URL + path), 404, "missing");
  }
  await expectError(await fetch(base), 405, "bad_request");
  await expectError(await fetch(base, { method: "OPTIONS" }), 405, "bad_request");
  await expectError(await fetch(`${base}/AS26BF`, { method: "PUT", body: "x" }), 405, "bad_request");
});

// The local limiter counts in fixed minutes, so start with enough of the current one left.
async function freshMinute() {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 10_000) await new Promise((done) => setTimeout(done, left + 100));
}

test("3 writes and 10 reads a minute, counted per IPv6 /64", async () => {
  await freshMinute();
  const net = `2001:db8:${run}:ffff`;
  const from = (i) => ({ "cf-connecting-ip": i % 2 ? `${net}::${i}` : `${net}:0:0:0:${i}` });
  for (let i = 0; i < 3; i++) assert.equal((await post("x", from(i))).status, 201);
  const refused = await post("x", from(3));
  assert.equal(refused.headers.get("retry-after"), "60");
  await expectError(refused, 429, "slow_down");
  for (let i = 0; i < 10; i++) {
    await expectError(await fetch(`${base}/ZZZZZZ`, { headers: from(i) }), 404, "missing");
  }
  await expectError(await fetch(`${base}/ZZZZZZ`, { headers: from(10) }), 429, "slow_down");
  await expectError(await fetch(`${base}/ZZZZZZ`, { method: "DELETE", headers: from(11) }), 429, "slow_down");
});

// KV failures and code collisions cannot be provoked locally, and a slow upload takes minutes, so these call the
// Worker with a stand-in KV.
const open = { limit: async () => ({ success: true }) };
const direct = (PACKS, body = "x") =>
  worker.fetch(
    new Request("http://x/v1/packs", { method: "POST", body, duplex: "half", headers: { "content-type": type } }),
    { PACKS, READS: open, WRITES: open },
  );

test("a used up KV limit is 503 full", async (t) => {
  t.mock.method(console, "error", () => {});
  const put = async () => {
    throw new Error("KV put() limit exceeded for the day.");
  };
  await expectError(await direct({ get: async () => null, put }), 503, "full");
});

test("a live code is not overwritten and no address is stored", async (t) => {
  t.mock.method(console, "error", () => {});
  const live = () => new Blob(["x"]).stream();
  const asked = [];
  const puts = [];
  const put = async (...call) => void puts.push(call);
  const made = await direct({ get: async (code) => (asked.push(code) < 3 ? live() : null), put });
  const { code, key, expires } = await made.json();
  assert.equal(code, asked[2]);
  assert.equal(puts.length, 1);
  assert.deepEqual(Object.keys(puts[0][2].metadata), ["keyHash"]);
  assert.equal(puts[0][2].expiration * 1000, Date.parse(expires));
  assert.ok(!JSON.stringify(puts[0][2]).includes(key));

  puts.length = 0;
  await expectError(await direct({ get: async () => live(), put }), 503, "full");
  assert.equal(puts.length, 0);
});

test("an upload that breaks off or never ends stores nothing", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const kv = { get: async () => null, put: async () => assert.fail("stored part of a pack") };
  const part = (then) =>
    new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(5));
        then?.(controller);
      },
    });
  const broken = part((controller) => setImmediate(() => controller.error(new Error("connection lost"))));
  await expectError(await direct(kv, broken), 400, "bad_request");

  let answer;
  direct(kv, part()).then((response) => (answer = response));
  const settle = () => new Promise((done) => setImmediate(done));
  await settle();
  t.mock.timers.tick(119_000);
  await settle();
  assert.equal(answer, undefined);
  t.mock.timers.tick(1_000);
  await settle();
  assert.ok(answer, "still waiting after two minutes");
  await expectError(answer, 400, "bad_request");
});
