import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import worker from "./order-worker.js";
import { fxMaxAgeMs, fxStorageKeys, parseErApiRates, parseNbrbRates, readFxRates } from "./fx-rates.js";

const originalFetch = globalThis.fetch;
const nbrbUrl = "https://api.nbrb.by/exrates/rates?periodicity=0";
const erApiUrl = "https://open.er-api.com/v6/latest/USD";
const fxUrl = "https://goel-order-api.o-el.workers.dev/fx";

afterEach(() => {
  globalThis.fetch = originalFetch;
});

const nbrbRows = [
  { Cur_Abbreviation: "USD", Cur_Scale: 1, Cur_OfficialRate: 3.0386, Date: "2026-12-15T00:00:00" },
  { Cur_Abbreviation: "EUR", Cur_Scale: 1, Cur_OfficialRate: 3.2708, Date: "2026-12-15T00:00:00" },
  { Cur_Abbreviation: "RUB", Cur_Scale: 100, Cur_OfficialRate: 3.6639, Date: "2026-12-15T00:00:00" },
  { Cur_Abbreviation: "UAH", Cur_Scale: 100, Cur_OfficialRate: 6.6901, Date: "2026-12-15T00:00:00" },
  { Cur_Abbreviation: "PLN", Cur_Scale: 10, Cur_OfficialRate: 8.4512, Date: "2026-12-15T00:00:00" }
];

const erApiPayload = {
  result: "success",
  time_last_update_unix: 1797283200,
  rates: { USD: 1, BYN: 3.033114, RUB: 83.21019, UAH: 45.355, EUR: 0.929898, PLN: 3.62 }
};

function close(actual, expected, tolerance = 1e-5) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
}

function createFixture({ values = new Map(), nbrb = "ok", erApi = "ok" } = {}) {
  const state = { fetches: [], values };
  globalThis.fetch = async (input) => {
    const url = String(input);
    state.fetches.push(url);
    if (url === nbrbUrl) {
      if (nbrb === "throw") throw new Error("NBRB transport unavailable");
      if (nbrb === "fail") return new Response("upstream error", { status: 502 });
      return Response.json(nbrbRows);
    }
    if (url === erApiUrl) {
      if (erApi === "throw") throw new Error("ER API transport unavailable");
      if (erApi === "fail") return new Response("upstream error", { status: 503 });
      return Response.json(erApiPayload);
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };
  const env = {
    ALLOWED_ORIGIN: "https://goel-store.github.io",
    ORDER_TRACKING: {
      get: async (key, type) => {
        const value = state.values.get(key);
        return type === "json" && value ? JSON.parse(value) : value ?? null;
      },
      put: async (key, value) => {
        state.values.set(key, value);
      }
    }
  };
  return { env, state };
}

test("converts NBRB official BYN rates into USD values per unit", () => {
  const record = parseNbrbRates(nbrbRows, 1797292800000);
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.source, "nbrb");
  assert.equal(record.rates.USD, 1);
  close(record.rates.BYN, 1 / 3.0386);
  close(record.rates.EUR, 3.2708 / 3.0386);
  close(record.rates.RUB, (3.6639 / 100) / 3.0386);
  close(record.rates.UAH, (6.6901 / 100) / 3.0386);
  close(record.rates.PLN, (8.4512 / 10) / 3.0386);
});

test("converts USD-based fallback rates into USD values per unit", () => {
  const record = parseErApiRates(erApiPayload, 1797292800000);
  assert.equal(record.source, "er-api");
  close(record.rates.BYN, 1 / 3.033114);
  close(record.rates.EUR, 1 / 0.929898);
  close(record.rates.RUB, 1 / 83.21019);
  close(record.rates.UAH, 1 / 45.355);
  close(record.rates.PLN, 1 / 3.62);
});

test("fetches rates once, caches them in KV and serves fresh cached rates", async () => {
  const { env, state } = createFixture();
  const keys = fxStorageKeys();
  const now = 1797292800000;
  const first = await readFxRates(env, now);
  assert.equal(first.source, "nbrb");
  assert.equal(state.fetches.length, 1);
  assert.ok(state.values.has(keys.rates));
  const stored = JSON.parse(state.values.get(keys.rates));
  assert.equal(stored.rates.USD, 1);

  const second = await readFxRates(env, now + fxMaxAgeMs - 1);
  assert.equal(second.fetchedAt, first.fetchedAt);
  assert.equal(state.fetches.length, 1);
});

test("refreshes expired rates and falls back to the secondary provider", async () => {
  const { env, state } = createFixture({ nbrb: "fail" });
  const now = 1797292800000;
  const record = await readFxRates(env, now);
  assert.equal(record.source, "er-api");
  assert.deepEqual(state.fetches, [nbrbUrl, erApiUrl]);
  close(record.rates.BYN, 1 / 3.033114);
});

test("keeps serving cached rates when every provider is unavailable", async () => {
  const keys = fxStorageKeys();
  const cached = { schemaVersion: 1, rates: { USD: 1, EUR: 1.07, BYN: 0.33, RUB: 0.012, UAH: 0.022, PLN: 0.276 }, fetchedAt: 1000, updatedAt: "2026-12-15T00:00:00.000Z", source: "nbrb" };
  const { env, state } = createFixture({ values: new Map([[keys.rates, JSON.stringify(cached)]]), nbrb: "fail", erApi: "fail" });
  const record = await readFxRates(env, 1000 + fxMaxAgeMs + 1);
  assert.deepEqual(record, cached);
  assert.deepEqual(state.fetches, [nbrbUrl, erApiUrl]);
});

test("refreshes a fresh cached record that is missing PLN", async () => {
  const keys = fxStorageKeys();
  const oldCached = { schemaVersion: 1, rates: { USD: 1, EUR: 1.07, BYN: 0.33, RUB: 0.012, UAH: 0.022 }, fetchedAt: 1000, updatedAt: "2026-12-15T00:00:00.000Z", source: "nbrb" };
  const { env, state } = createFixture({ values: new Map([[keys.rates, JSON.stringify(oldCached)]]) });
  const record = await readFxRates(env, 2000);
  assert.equal(record.source, "nbrb");
  assert.ok(record.rates.PLN > 0);
  assert.deepEqual(state.fetches, [nbrbUrl]);
});

test("serves /fx for allowed origins and rejects other origins and methods", async () => {
  const { env } = createFixture();
  const allowed = new Request(fxUrl, { headers: { Origin: "https://goel-store.github.io" } });
  const response = await worker.fetch(allowed, env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://goel-store.github.io");
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=300");
  const body = await response.json();
  assert.equal(body.schemaVersion, 1);
  assert.equal(body.rates.USD, 1);
  close(body.rates.BYN, 1 / 3.0386);
  close(body.rates.PLN, (8.4512 / 10) / 3.0386);
  assert.ok(body.updatedAt);

  const rejected = await worker.fetch(new Request(fxUrl, { headers: { Origin: "https://attacker.example" } }), env);
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get("Access-Control-Allow-Origin"), null);

  const wrongMethod = await worker.fetch(new Request(fxUrl, { method: "POST", headers: { Origin: "https://goel-store.github.io" } }), env);
  assert.equal(wrongMethod.status, 405);
});
