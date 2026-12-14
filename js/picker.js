/* Shared currency helpers and the searchable currency picker. */
(function () {
  'use strict';

  const META = window.CX_META || {};
  const POPULAR = ['USD', 'EUR', 'GBP', 'NGN', 'CAD', 'AUD', 'JPY', 'CHF', 'CNY', 'INR'];
  const byCode = new Map();
  let list = [];

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

  function setCurrencies(items) {
    list = items.map((c) => {
      const m = META[c.code] || { f: '', countries: [] };
      const symbol = c.symbol || c.code;
      return {
        ...c, symbol, flag: m.f, countries: m.countries,
        sName: norm(c.name), sCode: c.code.toLowerCase(),
        sPlaces: m.countries.map(norm), sAlias: norm(m.a || ''),
      };
    }).sort((a, b) => a.code.localeCompare(b.code));
    byCode.clear();
    list.forEach((c) => byCode.set(c.code, c));
  }

  const get = (code) => byCode.get(code) || { code, name: code, symbol: code, flag: (META[code] || {}).f || '', countries: (META[code] || {}).countries || [], type: 'currency' };

  function flag(code, size) {
    const f = get(code).flag;
    const cls = 'flag' + (size ? ' flag-' + size : '');
    return f ? `<img class="${cls}" src="assets/flags/${esc(f)}.svg" alt="" width="32" height="24" loading="lazy">`
      : `<span class="${cls} flag-none" aria-hidden="true">${esc(code.slice(0, 2))}</span>`;
  }

  /* Lower score = better match; null = no match */
  function score(c, q) {
    if (c.sCode === q) return 0;
    if (c.sName === q) return 1;
    const aliases = ' ' + c.sAlias + ' ';
    if (c.sPlaces[0] === q) return 2;
    if (c.sPlaces.includes(q) || aliases.includes(' ' + q + ' ')) return 3;
    if (c.sCode.startsWith(q)) return 4;
    if ((' ' + c.sName).includes(' ' + q)) return 5;
    if (c.sPlaces.some((p) => (' ' + p).includes(' ' + q)) || aliases.includes(' ' + q)) return 6;
    if (c.sName.includes(q) || c.symbol.toLowerCase() === q) return 7;
    return null;
  }

  function search(query) {
    const q = norm(query);
    if (!q) return list.slice();
    const rank = (c) => (POPULAR.includes(c.code) ? POPULAR.indexOf(c.code) : 99);
    return list.map((c) => [c, score(c, q)]).filter((x) => x[1] !== null)
      .sort((a, b) => a[1] - b[1] || rank(a[0]) - rank(b[0]) || a[0].code.localeCompare(b[0].code))
      .map((x) => x[0]);
  }

  /* ---------- Picker popover (dropdown on desktop, bottom sheet on phones) ---------- */
  const $ = (id) => document.getElementById(id);
  let anchor = null, onPick = null, current = '', active = 0, shown = [];

  function render() {
    const q = $('pickerSearch').value;
    const results = search(q);
    let html = '';
    shown = [];
    const option = (c) => {
      const i = shown.push(c.code) - 1;
      const where = c.countries.slice(0, 2).join(', ');
      return `<li role="option" id="opt-${i}" data-i="${i}" aria-selected="${c.code === current}">
        ${flag(c.code)}<span class="o-text"><b>${esc(c.code)}</b> <span>${esc(c.name)}</span><small>${esc(where)}</small></span><span class="o-sym">${esc(c.symbol)}</span></li>`;
    };
    if (!q.trim()) {
      const pop = POPULAR.filter((c) => byCode.has(c));
      if (pop.length) html += '<li role="presentation" class="group">Popular</li>' + pop.map((c) => option(get(c))).join('');
      html += '<li role="presentation" class="group">All currencies</li>';
    }
    html += results.map(option).join('');
    $('pickerList').innerHTML = results.length ? html : '<li role="presentation" class="group">No currency matches that search.</li>';
    active = 0;
    highlight(false);
  }

  function highlight(scroll) {
    const ul = $('pickerList');
    ul.querySelectorAll('.active').forEach((n) => n.classList.remove('active'));
    const el = $('opt-' + active);
    if (el) {
      el.classList.add('active');
      $('pickerSearch').setAttribute('aria-activedescendant', el.id);
      if (scroll) el.scrollIntoView({ block: 'nearest' });
    } else $('pickerSearch').removeAttribute('aria-activedescendant');
  }

  function position() {
    const p = $('picker');
    if (window.matchMedia('(max-width: 640px)').matches) { p.removeAttribute('style'); return; }
    const r = anchor.getBoundingClientRect();
    const width = Math.max(r.width, 400);
    const left = Math.min(Math.max(12, r.left), document.documentElement.clientWidth - width - 12);
    const below = window.innerHeight - r.bottom - 16;
    const above = r.top - 90;
    const up = below < 320 && above > below;
    const height = Math.max(260, Math.min(460, up ? above : below));
    const top = up ? r.top - height - 8 : Math.min(r.bottom + 8, window.innerHeight - height - 8);
    Object.assign(p.style, { width: width + 'px', left: left + 'px', top: Math.max(8, top) + 'px', height: height + 'px' });
  }

  function open(button, selected, callback) {
    if (!list.length) return;
    anchor = button; current = selected; onPick = callback;
    $('pickerSearch').value = '';
    $('picker').hidden = false;
    $('pickerBackdrop').hidden = false;
    document.body.classList.add('locked');
    button.setAttribute('aria-expanded', 'true');
    position();
    render();
    $('pickerList').scrollTop = 0;
    $('pickerSearch').focus({ preventScroll: true });
  }

  function close(returnFocus = true) {
    if ($('picker').hidden) return;
    $('picker').hidden = true;
    $('pickerBackdrop').hidden = true;
    document.body.classList.remove('locked');
    anchor.setAttribute('aria-expanded', 'false');
    if (returnFocus) anchor.focus({ preventScroll: true });
  }

  function choose(i) {
    const code = shown[i];
    if (!code) return;
    close();
    onPick(code);
  }

  function init() {
    $('pickerSearch').addEventListener('input', () => { render(); $('pickerList').scrollTop = 0; });
    $('pickerClose').addEventListener('click', () => close());
    $('pickerBackdrop').addEventListener('click', () => close());
    $('pickerList').addEventListener('click', (e) => {
      const li = e.target.closest('[data-i]');
      if (li) choose(+li.dataset.i);
    });
    $('picker').addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') { // keep focus inside the dialog
        e.preventDefault();
        (document.activeElement === $('pickerSearch') ? $('pickerClose') : $('pickerSearch')).focus();
        return;
      }
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step && shown.length) { e.preventDefault(); active = (active + step + shown.length) % shown.length; highlight(true); }
      if (e.key === 'Enter' && document.activeElement === $('pickerSearch')) { e.preventDefault(); choose(active); }
    });
    window.addEventListener('resize', () => { if (!$('picker').hidden) position(); });
  }

  window.CXCurrencies = { setCurrencies, get, flag, search, esc, all: () => list, has: (c) => byCode.has(c) };
  window.CXPicker = { init, open, close };
})();
