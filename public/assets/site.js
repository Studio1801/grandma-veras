import { DEFAULT_HOURS, DAYS, DAY_NAMES, TZ, fmtTime, fmtRange, todayYMD, addDays, dayKey, prettyDate , DEFAULT_CONTENT, fmtCopy, fmtParas } from './core.js';
import { sheetsHTML, goodsHTML } from './render.js';
import './local.js';

// Preview mode: the owner dashboard shows the site with ?preview=1, reading the draft instead of the live data.
export const PREVIEW = new URLSearchParams(location.search).has('preview') && (() => { try { return Boolean(localStorage.getItem('gv-owner') || sessionStorage.getItem('gv-owner')); } catch { return false; } })();
// Test mode: someone signed in to the dashboard on this browser can place test orders while the site
// still says "coming soon" to everyone else.
const OWNER_SIGNED_IN = (() => { try { return Boolean(localStorage.getItem('gv-owner') || sessionStorage.getItem('gv-owner')); } catch { return false; } })();
export const TEST_MODE = { on: false };
const ownerHeaders = () => { try { return { 'x-owner-password': localStorage.getItem('gv-owner') || sessionStorage.getItem('gv-owner') || '' }; } catch { return {}; } };

export { ownerHeaders };

export async function loadHours() {
  try {
    if (PREVIEW) {
      const r = await fetch('/api/hours?draft=1', { cache: 'no-store', headers: ownerHeaders() });
      if (r.ok) return (await r.json()).hours;
    }
    const r = await fetch('/api/hours', { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } catch {
    return DEFAULT_HOURS;
  }
}

if (PREVIEW) {
  window.__gvPreview = true;
  document.documentElement.classList.add('is-preview');
  // Keep links inside the preview.
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="/"]');
    if (!a || a.getAttribute('href').startsWith('/owner')) return;
    const url = new URL(a.href);
    url.searchParams.set('preview', '1');
    a.href = url.pathname + url.search + url.hash;
  }, true);
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mapLink = q => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q);

function nowHHMM() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}

function marketOn(data, key) {
  return data.markets.filter(m => m.day === key);
}

// What to say in the strip under the hero.
function todayLine(data) {
  const today = todayYMD();
  const key = dayKey(today);
  const now = nowHHMM();
  const k = data.kitchen.days[key];
  const parts = [];

  if (k && k.open) {
    if (now < k.to) parts.push(`Kitchen pickup today, ${fmtRange(k.from, k.to)}.`);
    else parts.push(`Kitchen pickup is done for today. It was ${fmtRange(k.from, k.to)}.`);
  }
  for (const m of marketOn(data, key)) {
    if (now < m.to) parts.push(`Find us at ${esc(m.name)} today, ${fmtRange(m.from, m.to)}.`);
    else parts.push(`We were at ${esc(m.name)} today.`);
  }
  if (!parts.length || parts.every(p => p.startsWith('Kitchen pickup is done') || p.startsWith('We were'))) {
    // Point to the next open slot.
    for (let i = 1; i <= 7; i++) {
      const ymd = addDays(today, i);
      const dk = dayKey(ymd);
      const when = i === 1 ? 'tomorrow' : DAY_NAMES[dk];
      const kd = data.kitchen.days[dk];
      const ms = marketOn(data, dk);
      if (kd && kd.open) { parts.push(`<i>Next pickup ${when}, ${fmtRange(kd.from, kd.to)} at the kitchen.</i>`); break; }
      if (ms.length) { parts.push(`<i>Next up ${when}: ${esc(ms[0].name)}, ${fmtRange(ms[0].from, ms[0].to)}.</i>`); break; }
    }
  }
  if (!(k && k.open) && !marketOn(data, key).length) parts.unshift('The kitchen is closed today.');
  return { label: `Today, ${prettyDate(today)}`, text: parts.join(' ') };
}

function renderHome(data) {
  const label = document.querySelector('[data-today-label]');
  const text = document.querySelector('[data-today-text]');
  if (label && text) {
    const t = todayLine(data);
    label.textContent = t.label;
    text.innerHTML = t.text + (data.notice ? ` <i>${esc(data.notice)}</i>` : '');
  }
  const lines = document.querySelector('[data-market-lines]');
  if (lines) {
    const order = d => DAYS.indexOf(d) === 0 ? 7 : DAYS.indexOf(d);
    lines.innerHTML = [...data.markets].sort((a, b) => order(a.day) - order(b.day)).map(m => `<li>
      <span class="day">${DAY_NAMES[m.day]}</span>
      <div><strong>${esc(m.name)}</strong><span>${fmtRange(m.from, m.to)}${m.place ? ', ' + esc(m.place) : ''}${m.confirmed ? '' : ' <span class="flag">to confirm</span>'}</span></div>
    </li>`).join('');
  }
}

const SHORT = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
function kitchenSummary(data) {
  const week = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const open = week.filter(k => data.kitchen.days[k].open);
  if (!open.length) return 'By arrangement';
  const same = open.every(k => data.kitchen.days[k].from === data.kitchen.days[open[0]].from && data.kitchen.days[k].to === data.kitchen.days[open[0]].to);
  const run = open.every((k, i) => i === 0 || week.indexOf(k) === week.indexOf(open[i - 1]) + 1);
  const d0 = data.kitchen.days[open[0]];
  if (same && run && open.length > 1) return `${SHORT[open[0]]} to ${SHORT[open[open.length - 1]]}, ${fmtRange(d0.from, d0.to)}`;
  if (same) return `${open.map(k => SHORT[k]).join(', ')}, ${fmtRange(d0.from, d0.to)}`;
  return open.map(k => `${SHORT[k]} ${fmtRange(data.kitchen.days[k].from, data.kitchen.days[k].to)}`).join(' · ');
}

function renderFooter(data) {
  const box = document.querySelector('[data-foot-hours]');
  if (!box) return;
  const order = d => DAYS.indexOf(d) === 0 ? 7 : DAYS.indexOf(d);
  const row = (label, value) => `<li><span>${esc(label)}</span><span class="leader" aria-hidden="true"></span><span>${esc(value)}</span></li>`;
  box.innerHTML = row('Kitchen pickup', kitchenSummary(data)) + [...data.markets].sort((a, b) => order(a.day) - order(b.day)).map(m => row(m.name, `${DAY_NAMES[m.day]}s, ${fmtRange(m.from, m.to)}`)).join('');
}

function renderHoursPage(data) {
  const table = document.querySelector('[data-hours-table] tbody');
  if (table) {
    const todayKey = dayKey(todayYMD());
    const week = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    table.innerHTML = week.map(k => {
      const d = data.kitchen.days[k];
      const ms = marketOn(data, k);
      const closedText = ms.length ? 'At the market' : 'Closed';
      const cls = [k === todayKey ? 'is-today' : '', d.open ? '' : 'is-closed'].join(' ').trim();
      return `<tr class="${cls}"><th scope="row">${DAY_NAMES[k]}${k === todayKey ? ' <span class="sr-only">(today)</span>' : ''}</th><td>${d.open ? fmtRange(d.from, d.to) : closedText}</td></tr>`;
    }).join('');
  }
  const notice = document.querySelector('[data-notice]');
  if (notice) notice.innerHTML = data.notice ? `<p class="notice">${esc(data.notice)}</p>` : '';
  const box = document.querySelector('[data-markets]');
  if (box) {
    const order = d => DAYS.indexOf(d) === 0 ? 7 : DAYS.indexOf(d);
    box.innerHTML = data.markets.length ? [...data.markets].sort((a, b) => order(a.day) - order(b.day)).map(m => `<article class="market-card">
      <div class="when">${DAY_NAMES[m.day]}s, ${fmtTime(m.from)} to ${fmtTime(m.to)}</div>
      <h3>${esc(m.name)}${m.confirmed ? '' : ' <span class="flag">to confirm</span>'}</h3>
      ${m.place || m.address ? `<p>${esc([m.place, m.address].filter(Boolean).join(', '))}</p>` : ''}
      ${m.note ? `<p class="muted">${esc(m.note)}</p>` : ''}
      ${m.address ? `<a class="arrow-link" href="${mapLink(m.address)}" rel="noopener">Directions<span class="arrow" aria-hidden="true"></span></a>` : ''}
    </article>`).join('') : '<p class="muted">No markets this season. Check back soon.</p>';
  }
}

if (matchMedia('(prefers-reduced-motion: reduce)').matches) document.querySelectorAll('video[autoplay]').forEach(v => { v.removeAttribute('autoplay'); v.pause(); });

if (document.querySelector('[data-today-text], [data-hours-table], [data-markets], [data-foot-hours]')) {
  // The HTML already shows the usual hours; swap in whatever Nathaniel last saved.
  loadHours().then(data => { renderHome(data); renderHoursPage(data); renderFooter(data); });
}

// Words, photos and menu Nathaniel saved from the owner page.
let contentPromise = null;
export function loadContent() {
  if (!contentPromise) {
    contentPromise = (PREVIEW
      ? fetch('/api/content?draft=1', { cache: 'no-store', headers: ownerHeaders() }).then(r => (r.ok ? r.json().then(d => d.content) : fetch('/api/content').then(x => x.json())))
      : fetch('/api/content', { cache: 'no-store' }).then(r => (r.ok ? r.json() : DEFAULT_CONTENT)))
      .catch(() => DEFAULT_CONTENT);
  }
  return contentPromise;
}

export function applyContent(c) {
  TEST_MODE.on = !PREVIEW && OWNER_SIGNED_IN && c.ordering !== 'on';
  document.documentElement.dataset.ordering = c.ordering === 'on' || TEST_MODE.on ? 'on' : 'soon';
  document.documentElement.dataset.payment = ['online', 'pickup', 'both'].includes(c.payment) ? c.payment : 'both';
  let tb = document.querySelector('[data-test-bar]');
  if (TEST_MODE.on && !tb) {
    tb = document.createElement('p');
    tb.className = 'test-bar';
    tb.dataset.testBar = '';
    tb.innerHTML = 'Test mode: ordering is on only for you, because you are signed in to the dashboard. Customers still see “coming soon.”';
    document.body.prepend(tb);
  } else if (!TEST_MODE.on && tb) tb.remove();
  document.querySelectorAll('[data-copy]').forEach(el => {
    const v = (c.copy && c.copy[el.dataset.copy]) ?? '';
    el.innerHTML = el.dataset.format === 'paras' ? fmtParas(v) : fmtCopy(v);
    if (el.dataset.hideEmpty !== undefined) el.hidden = !String(v).trim();
  });
  const bar = document.querySelector('[data-announce]');
  if (bar) {
    const v = (c.copy && c.copy.announcement) || '';
    bar.querySelector('p').innerHTML = fmtCopy(v);
    bar.hidden = !v.trim();
  }
  document.querySelectorAll('[data-photo]').forEach(fig => {
    const p = c.photos && c.photos[fig.dataset.photo];
    if (!p) return;
    const img = fig.querySelector('img');
    if (img.getAttribute('src') !== p.src) img.setAttribute('src', p.src);
    img.alt = p.alt || '';
    const cap = fig.querySelector('figcaption');
    if (cap) { cap.textContent = p.caption || ''; cap.hidden = !p.caption; }
  });
  const goods = document.querySelector('[data-goods]');
  if (goods && c.photos) goods.innerHTML = goodsHTML(c.photos.goods);
  const sheets = document.querySelector('[data-sheets]');
  if (sheets && c.menu) sheets.innerHTML = sheetsHTML(c.menu);
  document.dispatchEvent(new CustomEvent('gv:content', { detail: c }));
}

// In the dashboard's side preview, the owner's unsaved edits arrive by message and show at once.
let pushed = false;
if (PREVIEW && window.parent !== window) {
  addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data) return;
    const m = e.data;
    if (m.type === 'gv-content' && m.content) { pushed = true; applyContent(m.content); }
    if (m.type === 'gv-focus') {
      const el = m.sel ? document.querySelector(m.sel) : null;
      if (!el && m.sel !== 'top') return;
      if (!el) { scrollTo({ top: 0, behavior: m.instant ? 'auto' : 'smooth' }); return; }
      const r = el.getBoundingClientRect();
      const y = m.center ? r.top + scrollY - Math.max(80, (innerHeight - r.height) / 2) : r.top + scrollY - (m.offset ?? 90);
      scrollTo({ top: Math.max(0, y), behavior: m.instant ? 'auto' : 'smooth' });
      if (m.flash) { el.classList.remove('pv-flash'); void el.offsetWidth; el.classList.add('pv-flash'); setTimeout(() => el.classList.remove('pv-flash'), 1600); }
    }
  });
  parent.postMessage({ type: 'gv-ready' }, location.origin);
}

if (document.querySelector('[data-copy], [data-sheets], [data-goods], [data-announce]')) loadContent().then(c => { if (!pushed) applyContent(c); });
