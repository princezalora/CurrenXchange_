/* CurrenXchange data layer — Frankfurter API v2 (https://frankfurter.dev).
   No API key is needed, so there is no secret to protect in the browser.
   Handles caching, timeouts, one retry, response validation and stale fallback. */
(function () {
  'use strict';

  const BASE = 'https://api.frankfurter.dev/v2';
  const PREFIX = 'cx:v1:';
  const TTL = { latest: 15 * 60e3, history: 60 * 60e3, currencies: 24 * 60 * 60e3 };
  const TIMEOUT = 15000;
  const memory = new Map();
  const inflight = new Map();

  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  const isCode = (s) => typeof s === 'string' && /^[A-Z]{3}$/.test(s);
  const isRate = (r) => r && isDate(r.date) && isCode(r.base) && isCode(r.quote) &&
    Number.isFinite(r.rate) && r.rate > 0;

  function readCache(key) {
    if (memory.has(key)) return memory.get(key);
    try {
      const v = JSON.parse(localStorage.getItem(PREFIX + key));
      if (v && Number.isFinite(v.fetchedAt) && v.data) { memory.set(key, v); return v; }
    } catch (e) { /* storage blocked or corrupt: ignore */ }
    return null;
  }

  function writeCache(key, entry) {
    memory.set(key, entry);
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(entry));
    } catch (e) {
      // Quota full: drop our own old entries and carry on with the memory cache.
      try {
        Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
      } catch (err) { /* ignore */ }
    }
  }

  async function fetchJSON(path, attempt) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
    let res;
    try {
      res = await fetch(BASE + path, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) {
        const err = new Error('The rate service replied with status ' + res.status + '.');
        err.status = res.status;
        err.retryAfter = Number(res.headers.get('Retry-After')) || 1;
        throw err;
      }
      return await res.json();
    } catch (err) {
      const retriable = !err.status || err.status === 429 || err.status >= 500;
      if (attempt === 0 && retriable && navigator.onLine !== false) {
        await new Promise((r) => setTimeout(r, Math.min(err.retryAfter || 1, 5) * 1000));
        return fetchJSON(path, 1);
      }
      if (err.name === 'AbortError') throw new Error('The rate service took too long to respond.');
      if (err instanceof TypeError) throw new Error('Could not reach the rate service. Check your connection.');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /* Returns { data, fetchedAt, origin } where origin is:
     'network' just downloaded · 'cache' recent local copy · 'stale' old copy because the API failed */
  async function request(path, { ttl, validate, force }) {
    const hit = readCache(path);
    if (hit && !force && Date.now() - hit.fetchedAt < ttl) {
      return { data: hit.data, fetchedAt: hit.fetchedAt, origin: 'cache' };
    }
    if (inflight.has(path)) return inflight.get(path);
    const job = (async () => {
      try {
        const data = validate(await fetchJSON(path, 0));
        const fetchedAt = Date.now();
        writeCache(path, { data, fetchedAt });
        return { data, fetchedAt, origin: 'network' };
      } catch (err) {
        if (hit) return { data: hit.data, fetchedAt: hit.fetchedAt, origin: 'stale', error: err.message };
        throw err;
      } finally {
        inflight.delete(path);
      }
    })();
    inflight.set(path, job);
    return job;
  }

  function validRates(json) {
    if (!Array.isArray(json)) throw new Error('The rate service sent an unexpected response.');
    const rows = json.filter(isRate).map((r) => ({ date: r.date, base: r.base, quote: r.quote, rate: r.rate }));
    if (json.length && !rows.length) throw new Error('The rate service sent data that failed validation.');
    return rows;
  }

  function validCurrencies(json) {
    if (!Array.isArray(json)) throw new Error('The currency list was not in the expected format.');
    const list = json.filter((c) => c && isCode(c.iso_code) && typeof c.name === 'string' && c.type !== 'crypto')
      .map((c) => ({ code: c.iso_code, name: c.name, symbol: c.symbol || '', type: c.type || 'currency' }));
    if (!list.length) throw new Error('The currency list was empty.');
    return list;
  }

  const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

  window.CXApi = {
    daysAgo,

    currencies(force) {
      return request('/currencies', { ttl: TTL.currencies, validate: validCurrencies, force });
    },

    /* Rates for one base over a date window, grouped as { QUOTE: [{date, rate}, ...] } */
    async series(base, quotes, from, { group, ttl = TTL.latest, force } = {}) {
      let path = `/rates?base=${encodeURIComponent(base)}&quotes=${quotes.map(encodeURIComponent).join(',')}&from=${from}`;
      if (group) path += `&group=${group}`;
      const res = await request(path, { ttl, validate: validRates, force });
      const byQuote = {};
      res.data.filter((r) => r.base === base).forEach((r) => (byQuote[r.quote] = byQuote[r.quote] || []).push({ date: r.date, rate: r.rate }));
      Object.values(byQuote).forEach((a) => a.sort((x, y) => x.date.localeCompare(y.date)));
      return { byQuote, fetchedAt: res.fetchedAt, origin: res.origin, error: res.error };
    },

    /* Single latest pair — fallback for currencies that have not published recently */
    async latestPair(base, quote, force) {
      const res = await request(`/rate/${base}/${quote}`, {
        ttl: TTL.latest,
        force,
        validate: (j) => {
          if (!isRate(j) || j.base !== base || j.quote !== quote) throw new Error(`No rate is published for ${base} to ${quote}.`);
          return { date: j.date, rate: j.rate };
        },
      });
      return res;
    },

    TTL,
  };
})();
