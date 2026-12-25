// Pack codes for Clot: a short code stands for one .mrpack for 7 days. The archive is never unpacked here.

const PACK_TYPE = "application/x-modrinth-modpack+zip";
const MAX_BYTES = 1024 * 1024;
const TTL_SECONDS = 7 * 24 * 60 * 60;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE = /^[0-9A-HJKMNP-TV-Z]{6}$/;
const CREATE_TRIES = 5;
// For the whole upload, so that a client sending a byte now and then cannot hold a buffer for hours.
const UPLOAD_MS = 2 * 60 * 1000;
// KV also caches "no such key". 30 s is the shortest it allows, so new and deleted codes settle soonest.
const CACHE_SECONDS = 30;

const STATUS = {
  missing: 404,
  bad_code: 400,
  bad_request: 400,
  too_big: 413,
  slow_down: 429,
  full: 503,
  forbidden: 403,
};

export default {
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (error) {
      // Mostly KV over a daily or storage limit. The API has no code for other failures, so they answer the same.
      console.error(JSON.stringify({ message: "request failed", error: String(error) }));
      return fail("full");
    }
  },
};

async function route(request, env) {
  const { pathname } = new URL(request.url);
  if (pathname === "/v1/packs") {
    if (request.method !== "POST") return wrongMethod("POST");
    return create(request, env);
  }
  const entry = /^\/v1\/packs\/([^/]+)$/.exec(pathname);
  if (!entry) return fail("missing");
  if (request.method !== "GET" && request.method !== "DELETE") return wrongMethod("GET, DELETE");
  const code = normalize(entry[1]);
  if (!CODE.test(code)) return fail("bad_code");
  if (await limited(env.READS, request)) return fail("slow_down", { "retry-after": "60" });
  return request.method === "GET" ? read(code, env) : remove(code, request, env);
}

async function create(request, env) {
  if (await limited(env.WRITES, request)) return fail("slow_down", { "retry-after": "60" });
  // The type also keeps web pages out: a browser asks permission first, and this Worker never grants it.
  const type = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== PACK_TYPE) return fail("bad_request");

  let pack;
  let timer;
  try {
    // A canceled read looks like a finished one, so the deadline must reject instead of canceling the body.
    const late = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("upload too slow")), UPLOAD_MS);
    });
    pack = await Promise.race([readCapped(request.body), late]);
  } catch {
    return fail("bad_request"); // the upload broke off or took too long
  } finally {
    clearTimeout(timer);
  }
  if (!pack) return fail("too_big");
  if (pack.byteLength === 0) return fail("bad_request");

  const code = await freeCode(env);
  const key = hex(crypto.getRandomValues(new Uint8Array(32)));
  const expiration = Math.floor(Date.now() / 1000) + TTL_SECONDS;
  await env.PACKS.put(code, pack, { expiration, metadata: { keyHash: hex(await sha256(key)) } });
  return json(201, { code, key, expires: new Date(expiration * 1000).toISOString() });
}

async function read(code, env) {
  const pack = await env.PACKS.get(code, { type: "stream", cacheTtl: CACHE_SECONDS });
  if (!pack) return fail("missing");
  return new Response(pack, { headers: headers(PACK_TYPE) });
}

async function remove(code, request, env) {
  const { value, metadata } = await env.PACKS.getWithMetadata(code, { type: "stream", cacheTtl: CACHE_SECONDS });
  if (!value) return fail("missing");
  await value.cancel();
  const key = /^Bearer ([0-9a-f]{64})$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  const stored = metadata?.keyHash;
  if (!key || !stored) return fail("forbidden");
  const given = new TextEncoder().encode(hex(await sha256(key)));
  const expected = new TextEncoder().encode(stored);
  if (given.byteLength !== expected.byteLength || !crypto.subtle.timingSafeEqual(given, expected)) {
    return fail("forbidden");
  }
  await env.PACKS.delete(code);
  return new Response(null, { status: 204, headers: headers() });
}

// Best effort: KV has no "create only if absent", and a read may be up to a minute or more old.
async function freeCode(env) {
  for (let i = 0; i < CREATE_TRIES; i++) {
    const code = randomCode();
    const taken = await env.PACKS.get(code, { type: "stream", cacheTtl: CACHE_SECONDS });
    if (!taken) return code;
    await taken.cancel();
  }
  throw new Error("no free code found");
}

// 256 is a multiple of 32, so the low five bits of a random byte are unbiased.
function randomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => ALPHABET[byte & 31]).join("");
}

function normalize(text) {
  return text.toUpperCase().replaceAll("-", "").replaceAll("O", "0").replace(/[IL]/g, "1");
}

// Returns null above the cap. One fixed buffer, so a body sent byte by byte costs no more than a normal one.
async function readCapped(body) {
  if (!body) return new Uint8Array(0);
  const buffer = new Uint8Array(MAX_BYTES);
  const reader = body.getReader();
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return buffer.subarray(0, size);
    if (size + value.byteLength > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, size);
    size += value.byteLength;
  }
}

async function limited(limiter, request) {
  const { success } = await limiter.limit({ key: network(request.headers.get("cf-connecting-ip") ?? "unknown") });
  return !success;
}

// One IPv6 customer usually holds a whole /64, so that is what gets counted.
function network(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::").map((part) => part.split(":").filter(Boolean));
  const zeros = tail ? Array(Math.max(0, 8 - head.length - tail.length)).fill("0") : [];
  return [...head, ...zeros, ...(tail ?? [])].slice(0, 4).join(":");
}

function sha256(text) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function headers(type) {
  const base = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
  return type ? { ...base, "content-type": type } : base;
}

function json(status, value, extra) {
  return new Response(JSON.stringify(value), { status, headers: { ...headers("application/json"), ...extra } });
}

function fail(error, extra) {
  return json(STATUS[error], { error }, extra);
}

function wrongMethod(allow) {
  return json(405, { error: "bad_request" }, { allow });
}
