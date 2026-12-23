export const fxStorageKey = "fx:rates";
export const fxMaxAgeMs = 6 * 60 * 60 * 1000;
const fxRetentionSeconds = 7 * 24 * 60 * 60;
const requiredCurrencies = ["USD", "EUR", "BYN", "RUB", "UAH", "PLN"];
const nbrbUrl = "https://api.nbrb.by/exrates/rates?periodicity=0";
const erApiUrl = "https://open.er-api.com/v6/latest/USD";

export function fxStorageKeys() {
  return { rates: fxStorageKey };
}

function roundRate(value) {
  return Number(value.toPrecision(6));
}

export function validFxRates(rates) {
  if (!rates || typeof rates !== "object") return false;
  return requiredCurrencies.every((code) => {
    const value = Number(rates[code]);
    return Number.isFinite(value) && value > 0;
  });
}

function buildRecord(rates, updatedAt, source, now) {
  const normalized = {};
  for (const code of requiredCurrencies) normalized[code] = roundRate(Number(rates[code]));
  return { schemaVersion: 1, rates: normalized, updatedAt, fetchedAt: now, source };
}

export function parseNbrbRates(rows, now = Date.now()) {
  if (!Array.isArray(rows)) throw new Error("Invalid NBRB response");
  const byCode = new Map();
  for (const row of rows) {
    const code = String(row?.Cur_Abbreviation || "").trim().toUpperCase();
    const scale = Number(row?.Cur_Scale);
    const official = Number(row?.Cur_OfficialRate);
    if (!code || !Number.isFinite(scale) || scale <= 0 || !Number.isFinite(official) || official <= 0) continue;
    byCode.set(code, { perUnit: official / scale, date: row?.Date });
  }
  const usd = byCode.get("USD");
  if (!usd) throw new Error("NBRB response has no USD rate");
  const rates = { USD: 1 };
  for (const code of requiredCurrencies) {
    if (code === "USD") continue;
    if (code === "BYN") {
      rates.BYN = 1 / usd.perUnit;
      continue;
    }
    const entry = byCode.get(code);
    if (!entry) throw new Error(`NBRB response has no ${code} rate`);
    rates[code] = entry.perUnit / usd.perUnit;
  }
  const updatedAt = usd.date ? new Date(usd.date).toISOString() : new Date(now).toISOString();
  return buildRecord(rates, updatedAt, "nbrb", now);
}

export function parseErApiRates(payload, now = Date.now()) {
  if (!payload || payload.result !== "success" || !payload.rates || typeof payload.rates !== "object") {
    throw new Error("Invalid exchange rate response");
  }
  const rates = { USD: 1 };
  for (const code of requiredCurrencies) {
    if (code === "USD") continue;
    const perUsd = Number(payload.rates[code]);
    if (!Number.isFinite(perUsd) || perUsd <= 0) throw new Error(`Exchange rate response has no ${code} rate`);
    rates[code] = 1 / perUsd;
  }
  const updatedAt = Number.isFinite(Number(payload.time_last_update_unix))
    ? new Date(Number(payload.time_last_update_unix) * 1000).toISOString()
    : new Date(now).toISOString();
  return buildRecord(rates, updatedAt, "er-api", now);
}

async function fetchFreshFxRates(now) {
  let lastError = null;
  try {
    const response = await fetch(nbrbUrl, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`NBRB returned ${response.status}`);
    return parseNbrbRates(await response.json(), now);
  } catch (error) {
    lastError = error;
  }
  try {
    const response = await fetch(erApiUrl, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Exchange rate API returned ${response.status}`);
    return parseErApiRates(await response.json(), now);
  } catch (error) {
    lastError = error;
  }
  throw lastError || new Error("Exchange rates unavailable");
}

export async function readFxRates(env, now = Date.now()) {
  const kv = env.ORDER_TRACKING;
  let cached = null;
  if (kv) {
    try {
      cached = await kv.get(fxStorageKey, "json");
    } catch (error) {
      console.error("Could not read cached FX rates", error);
    }
  }
  const cachedFetchedAt = Number(cached?.fetchedAt);
  if (
    cached &&
    cached.schemaVersion === 1 &&
    validFxRates(cached.rates) &&
    Number.isFinite(cachedFetchedAt) &&
    now >= cachedFetchedAt &&
    now - cachedFetchedAt < fxMaxAgeMs
  ) {
    return cached;
  }
  try {
    const record = await fetchFreshFxRates(now);
    if (kv) {
      try {
        await kv.put(fxStorageKey, JSON.stringify(record), { expirationTtl: fxRetentionSeconds });
      } catch (error) {
        console.error("Could not cache FX rates", error);
      }
    }
    return record;
  } catch (error) {
    if (cached && cached.schemaVersion === 1 && validFxRates(cached.rates)) {
      console.error("Could not refresh FX rates; using cached rates", error);
      return cached;
    }
    throw error;
  }
}
