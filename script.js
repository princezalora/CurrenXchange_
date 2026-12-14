/* CurrenXchange — page behaviour. Data: js/api.js · Picker: js/picker.js */
(function () {
  'use strict';

  /* Fill these in to publish contact details and social links. Empty = not shown. */
  const SITE = {
    contactEmail: '',
    socials: [ /* { label: 'LinkedIn', url: 'https://www.linkedin.com/company/…' } */ ],
  };

  const Api = window.CXApi, Cur = window.CXCurrencies, Picker = window.CXPicker;
  const $ = (id) => document.getElementById(id);
  const esc = Cur.esc;
  const store = {
    get(k) { try { return localStorage.getItem('cx:' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('cx:' + k, v); } catch (e) { /* ignore */ } },
  };

  const TABLE_PAIRS = ['USD/EUR', 'USD/GBP', 'USD/NGN', 'USD/CAD', 'USD/AUD', 'USD/JPY', 'EUR/USD', 'GBP/USD', 'EUR/GBP', 'USD/CHF', 'USD/CNY', 'USD/INR'];
  const CARD_PAIRS = ['USD/EUR', 'USD/GBP', 'USD/NGN', 'USD/CAD', 'USD/AUD', 'EUR/USD', 'GBP/USD', 'USD/JPY'];

  const savedPair = (store.get('pair') || '').split('/');
  const state = {
    from: /^[A-Z]{3}$/.test(savedPair[0]) ? savedPair[0] : 'USD',
    to: /^[A-Z]{3}$/.test(savedPair[1]) ? savedPair[1] : 'GBP',
    quote: null,            // { rate, date, prev, prevDate, fetchedAt, origin }
    hBase: 'USD', hQuote: 'GBP', period: '30d',
    rows: [], sort: { key: null, dir: 1 }, dirAll: false,
  };

  /* ================= Formatting ================= */
  const nf = (opts) => new Intl.NumberFormat('en-US', opts);
  function fmtRate(r) {
    if (r >= 1000) return nf({ minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(r);
    if (r >= 1) return nf({ minimumFractionDigits: 4, maximumFractionDigits: 5 }).format(r);
    return nf({ minimumSignificantDigits: 4, maximumSignificantDigits: 6 }).format(r);
  }
  function decimals(code) {
    try { return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits; }
    catch (e) { return 2; }
  }
  function fmtMoney(v, code) {
    const d = decimals(code);
    if (v !== 0 && Math.abs(v) < 1) return nf({ maximumSignificantDigits: 4 }).format(v);
    return nf({ minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
  }
  const fmtDate = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) =>
    new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z'));
  function fmtStamp(ms) {
    const d = new Date(ms);
    const sameDay = d.toDateString() === new Date().toDateString();
    return new Intl.DateTimeFormat('en-GB', sameDay ? { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }
      : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
  }
  const pct = (now, then) => (then ? ((now - then) / then) * 100 : null);
  function moveHTML(p) {
    if (p === null || !Number.isFinite(p)) return '<span class="move flat">n/a</span>';
    const flat = Math.abs(p) < 0.005;
    const cls = flat ? 'flat' : p > 0 ? 'up' : 'down';
    const arrow = flat ? '■' : p > 0 ? '▲' : '▼';
    const word = flat ? 'unchanged' : p > 0 ? 'up' : 'down';
    return `<span class="move ${cls}"><span aria-hidden="true">${arrow}</span><span class="sr-only">${word} </span> ${flat ? '0.00' : (p > 0 ? '+' : '−') + Math.abs(p).toFixed(2)}%</span>`;
  }

  /* ================= Rates ================= */
  /* Latest and previous published rate for base → several quotes */
  async function latest(base, quotes, force) {
    const out = {};
    const wanted = quotes.filter((q) => q !== base);
    quotes.filter((q) => q === base).forEach((q) => {
      out[q] = { rate: 1, date: Api.daysAgo(0), prev: 1, prevDate: null, fetchedAt: Date.now(), origin: 'identity', points: [1, 1] };
    });
    if (!wanted.length) return out;
    const res = await Api.series(base, wanted, Api.daysAgo(14), { force });
    await Promise.all(wanted.map(async (q) => {
      const s = res.byQuote[q];
      if (s && s.length) {
        const last = s[s.length - 1], prev = s[s.length - 2];
        out[q] = { rate: last.rate, date: last.date, prev: prev ? prev.rate : null, prevDate: prev ? prev.date : null,
          fetchedAt: res.fetchedAt, origin: res.origin, points: s.map((p) => p.rate) };
      } else {
        try { // nothing in the last two weeks: ask for the most recent rate of any age
          const one = await Api.latestPair(base, q, force);
          out[q] = { rate: one.data.rate, date: one.data.date, prev: null, prevDate: null, fetchedAt: one.fetchedAt, origin: one.origin, points: [] };
        } catch (e) { out[q] = null; }
      }
    }));
    return out;
  }

  /* ================= Converter ================= */
  let seq = 0;

  function parseAmount() {
    const raw = $('amount').value.replace(/[,\s]/g, '');
    if (raw === '') return { error: 'Enter an amount to convert.' };
    if (!/^(\d+\.?\d*|\.\d+)$/.test(raw)) return { error: 'Use numbers only, for example 1,250.50.' };
    const value = Number(raw);
    if (value > 1e15) return { error: 'That amount is too large. Enter up to 1,000,000,000,000,000.' };
    return { value };
  }

  function setSelect(btn, code, label) {
    const c = Cur.get(code);
    btn.innerHTML = `${Cur.flag(code, 'lg')}<span class="s-text"><b>${esc(code)}</b><span>${esc(c.name)}</span></span><svg class="ico" aria-hidden="true"><use href="#i-chevron"/></svg>`;
    btn.setAttribute('aria-label', `${label}: ${code}, ${c.name}. Change currency`);
  }

  function renderSelectors() {
    setSelect($('fromBtn'), state.from, 'Send currency');
    setSelect($('toBtn'), state.to, 'Receive currency');
    setSelect($('hBaseBtn'), state.hBase, 'Base currency');
    setSelect($('hQuoteBtn'), state.hQuote, 'Target currency');
    $('fromSym').textContent = Cur.get(state.from).symbol;
    $('toSym').textContent = Cur.get(state.to).symbol;
  }

  function renderResult() {
    const amt = parseAmount();
    const q = state.quote;
    $('amountError').textContent = amt.error || '';
    $('amount').setAttribute('aria-invalid', String(Boolean(amt.error)));
    if (!q || amt.error) {
      $('result').textContent = '—';
      $('sentence').innerHTML = '&nbsp;';
    } else {
      const out = fmtMoney(amt.value * q.rate, state.to);
      $('result').textContent = out;
      $('result').classList.toggle('long', out.length > 13);
      const typed = nf({ maximumFractionDigits: 8 }).format(amt.value);
      $('sentence').textContent = `${typed} ${state.from} = ${out} ${state.to}`;
    }
  }

  function renderQuote() {
    const q = state.quote, from = state.from, to = state.to;
    renderResult();
    if (!q) {
      ['sRate', 'sMove', 'sUpdated'].forEach((id) => { $(id).textContent = '—'; });
      $('sMoveNote').innerHTML = $('sChecked').innerHTML = $('inverseRate').innerHTML = '&nbsp;';
      return;
    }
    $('unitRate').textContent = `1 ${from} = ${fmtRate(q.rate)} ${to}`;
    $('inverseRate').textContent = `1 ${to} = ${fmtRate(1 / q.rate)} ${from}`;
    $('sRate').textContent = `${fmtRate(q.rate)} ${to}`;
    $('sMove').innerHTML = moveHTML(pct(q.rate, q.prev));
    $('sMoveNote').textContent = q.prevDate
      ? `${q.rate - q.prev >= 0 ? '+' : '−'}${q.rate === q.prev ? '0' : fmtRate(Math.abs(q.rate - q.prev))} since ${fmtDate(q.prevDate, { day: 'numeric', month: 'short' })}`
      : (q.origin === 'identity' ? 'Same currency' : 'No earlier rate to compare');
    $('sUpdated').textContent = fmtDate(q.date);
    $('sChecked').textContent = `Rate date · checked ${fmtStamp(q.fetchedAt)}`;
    badge(q);
  }

  function badge(q) {
    const el = $('freshness');
    const map = {
      network: ['fresh', 'Latest daily rate'],
      cache: ['cached', `Cached · ${fmtStamp(q.fetchedAt)}`],
      stale: ['stale', `Saved copy · ${fmtStamp(q.fetchedAt)}`],
      identity: ['cached', 'Same currency'],
    };
    const [s, text] = map[q.origin];
    el.dataset.state = s;
    el.textContent = text;
  }

  function showError(msg) {
    $('convError').hidden = !msg;
    $('convError').querySelector('span').textContent = msg || '';
  }

  async function loadQuote(force) {
    const id = ++seq, { from, to } = state;
    $('convForm').classList.add('loading');
    $('convertBtn').disabled = true;
    $('convertBtn').textContent = 'Updating…';
    showError('');
    try {
      const q = (await latest(from, [to], force))[to];
      if (id !== seq) return; // a newer selection has superseded this one
      if (!q) throw new Error(`No rate is currently published for ${from} to ${to}.`);
      state.quote = q;
      renderQuote();
      if (q.origin === 'stale') showError(`Couldn't refresh. Showing the rate saved ${fmtStamp(q.fetchedAt)}.`);
    } catch (err) {
      if (id !== seq) return;
      state.quote = null;
      renderQuote();
      $('unitRate').textContent = 'Rate unavailable';
      $('freshness').dataset.state = 'stale';
      $('freshness').textContent = 'Unavailable';
      showError(err.message);
    } finally {
      if (id === seq) {
        $('convForm').classList.remove('loading');
        $('convertBtn').disabled = false;
        $('convertBtn').textContent = 'Convert Currency';
      }
    }
  }

  function setPair(from, to) {
    state.from = from; state.to = to; state.quote = null;
    store.set('pair', from + '/' + to);
    renderSelectors();
    renderResult();
    $('unitRate').textContent = 'Loading exchange rate…';
    loadQuote();
  }

  function initConverter() {
    const input = $('amount');
    input.addEventListener('input', renderResult);
    input.addEventListener('focus', () => { input.value = input.value.replace(/,/g, ''); input.select(); });
    input.addEventListener('blur', () => {
      const a = parseAmount();
      if (!a.error) input.value = nf({ minimumFractionDigits: 2, maximumFractionDigits: 8 }).format(a.value);
    });
    $('fromBtn').addEventListener('click', (e) => Picker.open(e.currentTarget, state.from, (c) => setPair(c, state.to)));
    $('toBtn').addEventListener('click', (e) => Picker.open(e.currentTarget, state.to, (c) => setPair(state.from, c)));
    let turns = 0;
    $('swapBtn').addEventListener('click', () => {
      turns += 1;
      $('swapBtn').style.setProperty('--turn', turns * 180 + 'deg');
      document.querySelectorAll('.box .select').forEach((b) => { b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash'); });
      setPair(state.to, state.from); // the reverse rate is requested from the API, not just 1/rate
    });
    $('convForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const a = parseAmount();
      renderResult();
      if (a.error) { input.focus(); return; }
      await loadQuote(true);
      const s = $('sentence');
      s.classList.remove('flash'); void s.offsetWidth; s.classList.add('flash');
    });
    $('retryBtn').addEventListener('click', () => (Cur.all().length ? loadQuote(true) : boot()));
  }

  function goToConverter(focusAmount) {
    $('converter').scrollIntoView({ block: 'start' });
    if (focusAmount) $('amount').focus({ preventScroll: true });
  }

  /* ================= Table, cards, hero ================= */
  async function loadMarkets(force) {
    const pairs = [...new Set([...TABLE_PAIRS, ...CARD_PAIRS])];
    const bases = {};
    pairs.forEach((p) => { const [b, q] = p.split('/'); (bases[b] = bases[b] || []).push(q); });
    const quotes = {};
    let failure = '';
    await Promise.all(Object.entries(bases).map(async ([b, qs]) => {
      try {
        const r = await latest(b, qs, force);
        qs.forEach((q) => { quotes[b + '/' + q] = r[q]; });
      } catch (err) { failure = err.message; }
    }));
    state.rows = TABLE_PAIRS.map((p, i) => {
      const q = quotes[p];
      const [base, quote] = p.split('/');
      return { i, pair: p, base, quote, q, name: `${Cur.get(base).name} ${Cur.get(quote).name}`, rate: q ? q.rate : null, move: q ? pct(q.rate, q.prev) : null };
    });
    renderTable(failure);
    renderCards(quotes);
    renderHeroRate(quotes['USD/EUR']);
  }

  function renderHeroRate(q) {
    const el = $('heroRate');
    el.dataset.state = !q ? 'stale' : q.origin === 'stale' ? 'stale' : 'fresh';
    el.lastElementChild.textContent = q ? `1 USD = ${fmtRate(q.rate)} EUR · ${q.origin === 'stale' ? 'saved rate from' : 'published'} ${fmtDate(q.date, { day: 'numeric', month: 'short' })}` : 'Latest rate unavailable';
  }

  function renderTable(failure) {
    const { key, dir } = state.sort;
    const rows = state.rows.slice().sort((a, b) => {
      if (!key) return a.i - b.i;
      if (a[key] === null) return 1;
      if (b[key] === null) return -1;
      const d = key === 'name' ? a.name.localeCompare(b.name) || a.i - b.i : a[key] - b[key];
      return d * dir;
    });
    $('ratesBody').innerHTML = rows.map((r) => `
      <tr>
        <th scope="row"><button type="button" class="pair-link" data-pair="${r.pair}" title="Open in converter">
          <span class="flags">${Cur.flag(r.base)}${Cur.flag(r.quote)}</span>
          <span><b>${r.base} / ${r.quote}</b><small>${esc(Cur.get(r.base).name)} to ${esc(Cur.get(r.quote).name)}</small></span></button></th>
        <td class="num c-rate">${r.q ? fmtRate(r.rate) : '—'}</td>
        <td class="num c-move">${moveHTML(r.move)}</td>
        <td class="num c-time">${r.q ? `${fmtDate(r.q.date, { day: 'numeric', month: 'short' })}<small>checked ${fmtStamp(r.q.fetchedAt)}</small>` : '—'}</td>
      </tr>`).join('');
    document.querySelectorAll('.rates th[data-key]').forEach((th) => {
      th.setAttribute('aria-sort', th.dataset.key === key ? (dir === 1 ? 'ascending' : 'descending') : 'none');
    });
    const stale = state.rows.some((r) => r.q && r.q.origin === 'stale');
    if (failure !== undefined) {
      $('ratesNote').textContent = failure ? `Some rates could not be loaded. ${failure}`
        : stale ? 'The rate service is unreachable; saved rates are shown with the time they were fetched.'
          : 'Change is measured from the previous published rate. Green means the quote currency figure rose.';
    }
  }

  function sparkline(points) {
    if (!points || points.length < 2) return '';
    const min = Math.min(...points), span = Math.max(...points) - min;
    const xy = points.map((v, i) => `${((i / (points.length - 1)) * 100).toFixed(1)},${(span ? 28 - ((v - min) / span) * 26 : 15).toFixed(1)}`).join(' ');
    const up = points[points.length - 1] >= points[0];
    return `<svg class="spark ${up ? 'up' : 'down'}" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${xy}"/></svg>`;
  }

  function renderCards(quotes) {
    $('pairGrid').innerHTML = CARD_PAIRS.map((p) => {
      const [b, t] = p.split('/');
      const q = quotes[p];
      return `<button type="button" class="pair-card" data-pair="${p}">
        <span class="pc-top"><span class="flags">${Cur.flag(b, 'lg')}${Cur.flag(t, 'lg')}</span>${moveHTML(q ? pct(q.rate, q.prev) : null)}</span>
        <span class="pc-code">${b} to ${t}</span>
        <span class="pc-rate">${q ? fmtRate(q.rate) : '—'}</span>
        <small>${q ? `1 ${b} in ${t}` : 'Rate unavailable'}</small>
        ${q ? sparkline(q.points) : ''}
      </button>`;
    }).join('');
  }

  function initMarkets() {
    document.querySelectorAll('.rates th[data-key] button').forEach((btn) => btn.addEventListener('click', () => {
      const key = btn.parentElement.dataset.key;
      state.sort = { key, dir: state.sort.key === key ? -state.sort.dir : (key === 'name' ? 1 : -1) };
      const opt = `${key}:${state.sort.dir}`;
      $('sortSelect').value = opt;
      renderTable();
    }));
    $('sortSelect').addEventListener('change', (e) => {
      const [key, dir] = e.target.value.split(':');
      state.sort = key === 'default' ? { key: null, dir: 1 } : { key, dir: Number(dir) };
      renderTable();
    });
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-pair]');
      if (!el) return;
      const [b, q] = el.dataset.pair.split('/');
      setPair(b, q);
      goToConverter(false);
      $('fromBtn').focus({ preventScroll: true });
    });
  }

  /* ================= History chart ================= */
  const PERIODS = {
    '24h': { days: 10, label: '24 hours' },
    '7d': { days: 7, label: '7 days' },
    '30d': { days: 30, label: '30 days' },
    '90d': { days: 90, label: '90 days' },
    '6m': { days: 183, label: '6 months' },
    '1y': { days: 365, label: '1 year' },
    '5y': { days: 1825, label: '5 years', group: 'week' },
  };
  let chart = null, hSeq = 0, points = [];

  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  function chartState(msg, retry) {
    const el = $('chartState');
    el.hidden = !msg;
    el.textContent = msg || '';
    if (retry) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-ghost btn-sm'; b.textContent = 'Try again';
      b.addEventListener('click', () => loadHistory(true));
      el.append(b);
    }
  }

  function clearSummary() {
    ['hValue', 'hHigh', 'hLow', 'hAvg'].forEach((id) => { $(id).textContent = '—'; });
    $('hChange').innerHTML = '';
  }

  async function loadHistory(force) {
    const id = ++hSeq;
    const { hBase: base, hQuote: quote, period } = state;
    const p = PERIODS[period];
    $('hPair').textContent = `${base} to ${quote} · ${p.label}`;
    $('hNote').textContent = '';
    chartState('Loading history…');
    try {
      let data, meta = { origin: 'identity' };
      if (base === quote) {
        data = [];
      } else {
        const res = await Api.series(base, [quote], Api.daysAgo(p.days), { group: p.group, ttl: Api.TTL.history, force });
        data = res.byQuote[quote] || [];
        if (period === '24h') data = data.slice(-2);
        meta = res;
      }
      if (id !== hSeq) return;
      if (data.length < 2) {
        points = []; destroyChart(); clearSummary();
        chartState(base === quote ? 'Choose two different currencies to see a chart.' : `Not enough published rates for ${base} to ${quote} over ${p.label}. Try a longer period.`);
        return;
      }
      points = data;
      const values = data.map((d) => d.rate);
      const first = values[0], last = values[values.length - 1];
      $('hValue').textContent = `${fmtRate(last)} ${quote}`;
      $('hChange').innerHTML = moveHTML(pct(last, first));
      $('hHigh').textContent = fmtRate(Math.max(...values));
      $('hLow').textContent = fmtRate(Math.min(...values));
      $('hAvg').textContent = fmtRate(values.reduce((a, b) => a + b, 0) / values.length);
      const range = `${fmtDate(data[0].date)} – ${fmtDate(data[data.length - 1].date)}`;
      $('hNote').textContent = [
        range,
        period === '24h' ? 'The source publishes daily, so this compares the last two published rates; there are no hourly points.' : p.group ? 'One point per week.' : 'One point per published day.',
        meta.origin === 'stale' ? `Saved copy from ${fmtStamp(meta.fetchedAt)}; the service is unreachable.` : `${meta.origin === 'cache' ? 'Cached' : 'Fetched'} ${fmtStamp(meta.fetchedAt)}.`,
      ].join(' · ');
      chartState('');
      drawChart();
    } catch (err) {
      if (id !== hSeq) return;
      points = []; destroyChart(); clearSummary();
      chartState(err.message, true);
    }
  }

  function destroyChart() { if (chart) { chart.destroy(); chart = null; } }

  function drawChart() {
    destroyChart();
    if (!points.length) return;
    if (!window.Chart) { chartState('The chart library did not load. Refresh the page to try again.'); return; }
    const up = points[points.length - 1].rate >= points[0].rate;
    const color = css(up ? '--up' : '--down');
    const short = state.period === '5y' || state.period === '1y' ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' };
    const weekly = Boolean(PERIODS[state.period].group);
    const ctx = $('chart').getContext('2d');
    chart = new window.Chart(ctx, {
      type: 'line',
      data: {
        labels: points.map((d) => d.date),
        datasets: [{
          label: `${state.hBase}/${state.hQuote}`,
          data: points.map((d) => d.rate),
          borderColor: color, borderWidth: 2.25, tension: 0,
          pointRadius: points.length <= 10 ? 4 : 0, pointHoverRadius: 6,
          pointBackgroundColor: color, fill: true,
          backgroundColor: (c) => {
            const a = c.chart.chartArea;
            if (!a) return 'transparent';
            const g = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
            g.addColorStop(0, color + '40'); g.addColorStop(1, color + '00');
            return g;
          },
        }],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        animation: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 400 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#102A56', padding: 12, displayColors: false, cornerRadius: 10,
            callbacks: {
              title: (i) => (weekly ? 'Week of ' : '') + fmtDate(points[i[0].dataIndex].date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
              label: (i) => `1 ${state.hBase} = ${fmtRate(i.parsed.y)} ${state.hQuote}`,
              afterLabel: (i) => (i.dataIndex ? `${pct(i.parsed.y, points[0].rate) >= 0 ? '+' : ''}${pct(i.parsed.y, points[0].rate).toFixed(2)}% from start` : 'Start of period'),
              footer: () => (weekly ? 'Weekly figure' : 'Daily rate · no time of day published'),
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: css('--muted'), maxRotation: 0, autoSkip: true, maxTicksLimit: window.innerWidth < 640 ? 4 : 8, callback(v) { return fmtDate(this.getLabelForValue(v), short); } } },
          y: { position: 'right', grid: { color: css('--line') }, border: { display: false }, ticks: { color: css('--muted'), maxTicksLimit: 6, callback: (v) => nf({ maximumSignificantDigits: 6 }).format(v) } },
        },
      },
    });
  }

  function initHistory() {
    const change = () => { renderSelectors(); loadHistory(); };
    $('hBaseBtn').addEventListener('click', (e) => Picker.open(e.currentTarget, state.hBase, (c) => { state.hBase = c; change(); }));
    $('hQuoteBtn').addEventListener('click', (e) => Picker.open(e.currentTarget, state.hQuote, (c) => { state.hQuote = c; change(); }));
    $('hSwapBtn').addEventListener('click', () => { [state.hBase, state.hQuote] = [state.hQuote, state.hBase]; change(); });
    $('periods').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-p]');
      if (!b) return;
      state.period = b.dataset.p;
      $('periods').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      loadHistory();
    });
  }

  /* ================= Directory ================= */
  function renderDirectory() {
    const q = $('dirSearch').value.trim();
    const results = Cur.search(q);
    const visible = q || state.dirAll ? results : results.slice(0, 24);
    $('dirGrid').innerHTML = visible.map((c) => {
      const countries = c.countries.join(', ') || (c.type === 'metal' ? 'Precious metal' : 'International');
      const many = c.countries.length > 3;
      return `<li class="dir-card">
        <div class="dc-top">${Cur.flag(c.code, 'lg')}<div><h3>${esc(c.name)}</h3><p><b>${esc(c.code)}</b> · Symbol ${esc(c.symbol)}</p></div></div>
        ${many ? `<details><summary>${esc(c.countries.slice(0, 2).join(', '))} +${c.countries.length - 2} more</summary><p>${esc(countries)}</p></details>` : `<p class="dc-countries">${esc(countries)}</p>`}
        <button type="button" class="text-btn" data-use="${c.code}">Convert ${c.code} →</button>
      </li>`;
    }).join('');
    $('dirEmpty').hidden = results.length > 0 || !Cur.all().length;
    $('dirMore').hidden = Boolean(q) || results.length <= 24;
    $('dirMore').textContent = state.dirAll ? 'Show fewer' : `Show all ${results.length} currencies`;
  }

  function initDirectory() {
    $('dirSearch').addEventListener('input', renderDirectory);
    $('dirMore').addEventListener('click', () => {
      state.dirAll = !state.dirAll;
      renderDirectory();
      if (!state.dirAll) $('currencies').scrollIntoView({ block: 'start' });
    });
    $('dirGrid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-use]');
      if (!b) return;
      const code = b.dataset.use;
      setPair(code, code === state.to ? (code === 'USD' ? 'EUR' : 'USD') : state.to);
      goToConverter(true);
    });
  }

  /* ================= Page chrome ================= */
  function initChrome() {
    const menu = $('menu'), btn = $('menuBtn');
    const setMenu = (open) => {
      menu.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
      btn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      btn.querySelector('use').setAttribute('href', open ? '#i-close' : '#i-menu');
    };
    btn.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
    menu.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
    document.addEventListener('click', (e) => { if (!e.target.closest('#nav')) setMenu(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); btn.focus(); } });
    window.matchMedia('(min-width: 961px)').addEventListener('change', () => setMenu(false));

    $('themeBtn').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      store.set('theme', next);
      drawChart();
    });
    $('getStarted').addEventListener('click', () => goToConverter(true));

    const links = [...menu.querySelectorAll('a')];
    const spy = () => {
      let current = null;
      links.forEach((a) => { if (document.querySelector(a.hash).getBoundingClientRect().top <= window.innerHeight * 0.35) current = a; });
      links.forEach((a) => (a === current ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
      $('nav').classList.toggle('scrolled', window.scrollY > 8);
    };
    window.addEventListener('scroll', spy, { passive: true });
    spy();

    document.querySelectorAll('[data-dialog]').forEach((b) => b.addEventListener('click', () => $(b.dataset.dialog).showModal()));
    document.querySelectorAll('dialog').forEach((d) => d.addEventListener('click', (e) => {
      if (e.target === d || e.target.closest('[data-close]')) d.close();
    }));
    $('contactBody').innerHTML = SITE.contactEmail
      ? `<p>Questions or corrections? Email <a href="mailto:${esc(SITE.contactEmail)}">${esc(SITE.contactEmail)}</a>.</p>`
      : '<p>A contact address has not been published yet.</p>';
    if (SITE.socials.length) {
      $('socials').hidden = false;
      $('socials').innerHTML = SITE.socials.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.label)}</a></li>`).join('');
    }
    $('year').textContent = new Date().getFullYear();
  }

  /* ================= Start ================= */
  async function boot() {
    showError('');
    try {
      const res = await Api.currencies();
      Cur.setCurrencies(res.data);
      const fix = (k, d) => { if (!Cur.has(state[k])) state[k] = d; };
      fix('from', 'USD'); fix('to', 'GBP');
      renderSelectors();
      renderDirectory();
      $('dirCount').textContent = `${res.data.length} currencies and units supported by our data source.`;
      await Promise.all([loadQuote(), loadMarkets(), loadHistory()]);
    } catch (err) {
      showError(err.message);
      $('unitRate').textContent = 'Rate unavailable';
      $('freshness').dataset.state = 'stale';
      $('freshness').textContent = 'Unavailable';
      renderHeroRate(null);
      chartState('Currency data could not be loaded. Use "Try again" in the converter.');
      $('ratesNote').textContent = err.message;
      $('dirCount').textContent = 'The currency list could not be loaded.';
    }
  }

  function refresh() {
    if (document.hidden) return;
    if (!Cur.all().length) { boot(); return; }
    loadQuote(); loadMarkets(); loadHistory();
  }

  Picker.init();
  initChrome();
  initConverter();
  initMarkets();
  initHistory();
  initDirectory();
  renderSelectors();
  boot();
  setInterval(refresh, Api.TTL.latest);
  window.addEventListener('online', refresh);
})();
