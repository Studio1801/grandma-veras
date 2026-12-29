// Owner dashboard for Grandma Vera's.
// Four tabs: Orders (by pickup day), Menu, Hours, Website (edited in the order the page reads).
// Menu, hours and website edits save on their own to a draft. Preview shows the draft; Publish puts it live.
// Sold out switches and order changes go live right away.
import './local.js';
import { DAY_NAMES, COPY_FIELDS, PHOTO_SLOTS, TZ, MAX_GOODS, slug, money, priceText, todayYMD, addDays, prettyDate, dayKey, fmtRange, upgradeContent, SERVE, serveOptions, prepDays, maxPerDay, stockFor, itemWindow, slotSettings, priceLine, upcomingDates, spotWindow, pickupSpots, fmtTime } from './core.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TABS = ['orders', 'menu', 'hours', 'site', 'reviews'];
const AREA_NAMES = { menu: 'Menu', hours: 'Hours', site: 'Website' };
// One step for him: an order waits, then it is picked up. 'ready' can still come from the Square app, and counts as waiting.
const GROUPS = [['new', 'Waiting for pickup'], ['picked-up', 'Picked up'], ['cancelled', 'Cancelled']];
const STATE = { new: 'Waiting', ready: 'Waiting', 'picked-up': 'Picked up', cancelled: 'Cancelled' };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Who is signed in ---------- */
// Studio 1801's standard login (dash-login.js) handles devices, signing in and signing out. Private things are asked for through it.
const Login = window.DashLogin;
// Only a note that somebody is signed in on this browser, so the website can show its preview. It opens nothing by itself,
// and signing out removes it.
const HERE = `${window.DASH.id}-private-on`;

const S = {
  view: 'orders',
  content: null, live: null,
  hours: null, liveHours: null,
  orders: [], seen: new Set(),
  status: { any: false },
  day: null, query: '', checkedAt: null,
  save: 'idle', saveMsg: '',
  ratingsMap: {}, replies: {}, realOrders: []
};

// On owner.grandmaveras.com the dashboard sits at the root, so links to the public website point at www.
const SITE_ORIGIN = location.hostname.startsWith('owner.') ? `https://www.${location.hostname.slice(6)}` : location.origin;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const V = name => $(`[data-v="${name}"]`);

/* ---------- Basics ---------- */
async function api(url, body) {
  if (url === '/api/orders' && body && isPractice(body.id)) return keepPractice(body); // never leaves this page
  try { return await Login.ask(url, body === undefined ? 'GET' : 'POST', body); }
  catch (err) { if (err.out) { forget(); throw new Error('signed out'); } throw err; }
}
// Signed out, or this device was removed: customer details leave this page's memory too.
function forget() {
  clearInterval(pollTimer);
  S.orders = []; S.realOrders = []; S.ratingsMap = {}; S.replies = {}; S.seen = new Set();
}

let toastTimer = null;
function toast(msg, bad = false) {
  if (!msg || msg === 'signed out') return;
  const t = $('[data-toast]');
  t.textContent = msg;
  t.classList.toggle('bad', bad);
  t.classList.remove('show');
  void t.offsetWidth;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3400);
}

// Runs a DOM change as a smooth transition where the browser supports it.
function transition(update, kind = 'fade') {
  if (reduced || !document.startViewTransition) { update(); return; }
  const root = document.documentElement;
  root.dataset.vt = kind;
  const t = document.startViewTransition(update);
  t.ready.catch(() => {});
  t.updateCallbackDone.catch(() => {});
  t.finished.catch(() => {}).finally(() => { if (root.dataset.vt === kind) delete root.dataset.vt; });
}

// A calm confirm box instead of the browser's own.
function ask({ title, text = '', ok = 'OK', cancel = 'Go back', danger = false, more = '' }) {
  return new Promise(resolve => {
    const m = $('[data-modal]');
    const last = document.activeElement;
    m.innerHTML = `<div class="ow-modal-card" role="alertdialog" aria-modal="true" aria-labelledby="m-title" aria-describedby="m-text">
      <h2 id="m-title">${esc(title)}</h2>
      <div id="m-text">${more}${text ? `<p>${esc(text)}</p>` : ''}</div>
      <div class="ow-modal-actions"><button type="button" class="btn text" data-no>${esc(cancel)}</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button></div>
    </div>`;
    m.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => m.classList.add('open')));
    const done = v => {
      m.classList.remove('open');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => { m.hidden = true; m.innerHTML = ''; if (last && last.focus) last.focus({ preventScroll: true }); }, 220);
      resolve(v);
    };
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
    document.addEventListener('keydown', onKey, true);
    m.onclick = e => {
      if (e.target.closest('[data-yes]')) done(true);
      else if (e.target.closest('[data-no]') || e.target === m) done(false);
    };
    setTimeout(() => $('[data-yes]', m).focus(), 60);
  });
}

const joinAnd = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const orderTotal = o => (typeof o.total === 'number' ? o.total : (o.items || []).reduce((s, i) => s + (i.total || 0), 0));
const longDate = d => prettyDate(d, { weekday: 'long', month: 'long', day: 'numeric' });
const shortDate = d => prettyDate(d, { month: 'short', day: 'numeric' });
const relDay = d => d === todayYMD() ? 'Today' : d === addDays(todayYMD(), 1) ? 'Tomorrow' : prettyDate(d, { weekday: 'long' });
const clock = d => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(d);
const sw = (on, attrs, label) => `<label class="sw"><input type="checkbox" ${on ? 'checked' : ''} ${attrs} aria-label="${esc(label)}"><span aria-hidden="true"></span></label>`;
const fileInput = (attrs, multiple = false) => `<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" ${multiple ? 'multiple' : ''} ${attrs}>`;
const allItemsOf = c => (c.menu || []).flatMap(g => g.items || []);
// The same item on the live website, for switches that are live right away. In practice mode the live menu is left alone.
const liveTwin = id => (S.status.practice ? undefined : allItemsOf(S.live).find(x => x.id === id));
const allItems = () => S.content.menu.flatMap((g, gi) => g.items.map((it, ii) => ({ it, gi, ii, group: g.group })));
const copyField = key => COPY_FIELDS.find(f => f.key === key);
const grow = el => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; };

/* ---------- Draft: what changed since the last publish ---------- */
const normMenu = menu => JSON.stringify((menu || []).map(g => ({
  g: g.group || '', b: g.blurb || '',
  i: (g.items || []).map(it => ({
    n: it.name || '', s: it.sub || '', d: it.desc || '', o: it.one || '',
    z: (it.sizes || []).map(z => [z.label || 'Each', Number(z.price)]),
    f: (it.flavors || []).map(f => f.name),
    p: it.photo ? it.photo.src : '',
    a: prepDays(it), v: serveOptions(it).join(), x: maxPerDay(it), k: JSON.stringify(it.stock || {}), w: JSON.stringify([it.window || null, it.windows || {}])
  }))
})));
const normHours = h => (h ? JSON.stringify({ d: h.kitchen.days, m: (h.markets || []).map(({ id, ...m }) => m), n: h.notice || '', t: slotSettings(h) }) : '');

function changedAreas() {
  const out = [];
  if (S.content && S.live && normMenu(S.content.menu) !== normMenu(S.live.menu)) out.push('menu');
  if (S.hours && S.liveHours && normHours(S.hours) !== normHours(S.liveHours)) out.push('hours');
  if (S.content && S.live && ((S.content.ordering || 'soon') !== (S.live.ordering || 'soon') || (S.content.payment || 'both') !== (S.live.payment || 'both') || JSON.stringify(S.content.copy) !== JSON.stringify(S.live.copy) || JSON.stringify(S.content.photos) !== JSON.stringify(S.live.photos))) out.push('site');
  return out;
}

/* ---------- Saving to the draft ---------- */
const timers = {};
const dirty = { content: false, hours: false };
const sending = { content: false, hours: false };

function contentProblem() {
  for (const g of S.content.menu) {
    if (!String(g.group || '').trim()) return 'Every menu section needs a name.';
    for (const it of g.items) {
      if (!String(it.name || '').trim()) return 'Every menu item needs a name.';
      if (it.sizes.some(z => z.price === '' || Number.isNaN(Number(z.price)) || Number(z.price) < 0)) return `${it.name} needs a price.`;
    }
  }
  if (!S.content.menu.some(g => g.items.length)) return 'The menu needs at least one item.';
  return '';
}

function hoursProblem() {
  for (const d of WEEK) {
    const v = S.hours.kitchen.days[d];
    if (v.open && (!v.from || !v.to || v.from >= v.to)) return `${DAY_NAMES[d]}: closing time needs to be after opening time.`;
  }
  for (const m of S.hours.markets) {
    if (!String(m.name || '').trim()) return 'Each market needs a name.';
    if (!m.from || !m.to || m.from >= m.to) return `${m.name}: closing time needs to be after opening time.`;
  }
  return '';
}

function setSave(state, msg = '') {
  S.save = state;
  S.saveMsg = msg;
  renderChrome();
}

function queue(kind, delay = 650) {
  dirty[kind] = true;
  if (kind === 'content') lpPushSoon();
  S.status = { ...S.status, any: true };
  clearTimeout(timers[kind]);
  timers[kind] = setTimeout(() => flush(kind), delay);
  setSave('saving');
}

async function flush(kind) {
  clearTimeout(timers[kind]);
  if (!dirty[kind]) return true;
  const problem = kind === 'content' ? contentProblem() : hoursProblem();
  if (problem) { setSave('fix', problem); return false; }
  dirty[kind] = false;
  sending[kind] = true;
  try {
    const res = kind === 'content'
      ? await api('/api/content', { op: 'save', content: S.content })
      : await api('/api/hours', S.hours);
    if (kind === 'hours') S.hours.markets.forEach((m, i) => { if (!m.id && res.hours.markets[i]) m.id = res.hours.markets[i].id; });
    S.status = res.status;
    setSave(dirty.content || dirty.hours ? 'saving' : 'saved');
    return true;
  } catch (err) {
    dirty[kind] = true;
    if (err.message !== 'signed out') setSave('error', err.message);
    return false;
  } finally { sending[kind] = false; }
}

async function flushAll() {
  const a = await flush('content');
  const b = await flush('hours');
  return a && b;
}

// Edits that have not reached the website yet. If a login runs out they wait here and are sent after signing in again.
const EDITS = { content: () => (contentProblem() ? null : ['/api/content', 'POST', { op: 'save', content: S.content }]), hours: () => (hoursProblem() ? null : ['/api/hours', 'POST', S.hours]) };
const unsaved = () => (S.content && S.hours ? Object.keys(EDITS).filter(k => dirty[k] || sending[k]).map(k => EDITS[k]()).filter(Boolean) : []);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });

/* ---------- Top bar, badges and the publish bar ---------- */
function moveInk(animate = true) {
  const ink = $('[data-ink]');
  const btn = $(`.ow-tabs [data-view="${S.view}"]`);
  if (!btn || !ink) return;
  if (!animate) ink.classList.add('still');
  ink.style.width = `${btn.offsetWidth}px`;
  ink.style.height = `${btn.offsetHeight}px`;
  ink.style.transform = `translate(${btn.offsetLeft}px, ${btn.offsetTop}px)`;
  if (!animate) requestAnimationFrame(() => requestAnimationFrame(() => ink.classList.remove('still')));
}
window.addEventListener('resize', () => { moveInk(false); moveStripInk(false); });
// Tab widths change when the order count or a draft dot appears, or when the fonts finish loading: keep the highlight on the tab.
if ('ResizeObserver' in window) { const ro = new ResizeObserver(() => moveInk(false)); $$('.ow-tabs [data-view]').forEach(b => ro.observe(b)); }
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { moveInk(false); if (typeof lpInk === 'function' && lp.el) lpInk(false); });

function renderChrome() {
  lpPushSoon();
  const areas = changedAreas();
  $$('[data-dot]').forEach(d => { d.hidden = !areas.includes(d.dataset.dot); });
  const fresh = S.orders.filter(o => waiting(o) && o.pickup.date >= todayYMD()).length;
  const badge = $('[data-new-count]');
  if (badge) { badge.hidden = !fresh; badge.textContent = fresh; }

  const practice = Boolean(S.status.practice);
  const strip = $('[data-practice]');
  if (strip.hidden === practice) {
    strip.hidden = !practice;
    strip.innerHTML = practice ? `<span><b>Practice mode.</b> Change anything you like. Nothing shows on the website yet.</span>${S.studio ? '<button type="button" data-practice-off>Turn off</button>' : ''}` : '';
    $('[data-dock]').dataset.html = '';
    sizeBand();
  }
  const on = $('#dl-practice');
  if (on) on.hidden = practice || !S.studio;

  const dock = $('[data-dock]');
  const hasDraft = S.status.any || dirty.content || dirty.hours;
  document.body.classList.toggle('has-dock', hasDraft);
  dock.classList.toggle('show', hasDraft);
  if (!hasDraft) return;
  const title = areas.length ? `Unpublished changes to ${joinAnd(areas.map(a => AREA_NAMES[a]))}` : 'Unpublished draft';
  const note = S.save === 'saving' ? 'Saving\u2026'
    : S.save === 'fix' ? S.saveMsg
    : S.save === 'error' ? `Not saved. ${S.saveMsg}`
    : practice ? 'Saved for you. Customers don\u2019t see it.' : areas.length ? 'Saved. Customers see it once you publish.' : 'Nothing differs from the live website.';
  const bad = S.save === 'fix' || S.save === 'error';
  const html = `<span class="dock-dot ${S.save === 'saving' ? 'busy' : bad ? 'bad' : ''}" aria-hidden="true"></span>
    <span class="dock-text"><strong>${esc(title)}</strong><small class="${bad ? 'bad' : ''}">${esc(note)}</small></span>
    <span class="dock-btns">
      <button type="button" class="btn text on-dark" data-discard>Discard</button>
      <button type="button" class="btn soft on-dark" data-preview-open>Preview</button>
      ${practice ? '' : '<button type="button" class="btn light" data-publish>Publish</button>'}
    </span>`;
  if (dock.dataset.html !== html) { dock.innerHTML = html; dock.dataset.html = html; }
}

/* ---------- Header band ---------- */
// The green band behind the page title. It ends a little below the title so the first card overlaps it.
function sizeBand() {
  const band = $('[data-band]');
  const view = V(S.view);
  if (!band || !view || view.hidden) return;
  const last = $('.pg-lede', view) || $('.pg-head', view);
  if (!last) return;
  const bottom = last.getBoundingClientRect().bottom + window.scrollY;
  band.style.height = `${Math.round(bottom + (matchMedia('(max-width: 820px)').matches ? 52 : 74))}px`;
}
window.addEventListener('resize', sizeBand);
window.addEventListener('scroll', () => document.body.classList.toggle('scrolled', window.scrollY > 8), { passive: true });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(sizeBand);

function setBandPhoto(name) {
  const app = $('[data-dash]');
  if (app.dataset.tab === name) return;
  app.dataset.tab = name;
  const ph = $('[data-band-photo]');
  ph.classList.remove('in');
  void ph.offsetWidth;
  ph.classList.add('in');
}

/* ---------- Navigation ---------- */
const RENDER = { orders: () => renderOrders(), menu: () => renderMenu(), hours: () => renderHours(), site: () => renderSite(), reviews: () => renderReviews() };

function show(name, { instant = false, anchor } = {}) {
  if (!TABS.includes(name)) name = 'orders';
  const from = TABS.indexOf(S.view);
  const to = TABS.indexOf(name);
  const run = () => {
    S.view = name;
    try { sessionStorage.setItem('gv-dash-view', name); } catch {}
    $$('[data-view]').forEach(b => { if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $$('[data-v]').forEach(s => { s.hidden = s.dataset.v !== name; });
    setBandPhoto(name);
    RENDER[name]();
    lpSync();
    if (name === 'reviews') { const had = JSON.stringify(S.ratingsMap || {}); loadRatings().then(() => { if (S.view === 'reviews' && JSON.stringify(S.ratingsMap) !== had) renderReviews(); }); }
    window.scrollTo(0, 0);
    moveInk(!instant);
    sizeBand();
    if (anchor) { const el = document.getElementById(anchor); if (el) el.scrollIntoView({ block: 'start' }); }
  };
  if (instant || from === to) { run(); return; }
  transition(run, to > from ? 'fwd' : 'back');
}

document.addEventListener('click', async e => {
  const nav = e.target.closest('[data-view], [data-go]');
  if (nav && !nav.closest('[data-preview]')) { e.preventDefault(); show(nav.dataset.view || nav.dataset.go, { anchor: nav.dataset.anchor }); return; }
  if (e.target.closest('[data-publish]')) return publish();
  if (e.target.closest('[data-practice-off]')) return practice(false);
  if (e.target.closest('#dl-practice')) return practice(true);
  if (e.target.closest('[data-discard]')) return discard();
  if (e.target.closest('[data-preview-open]')) return openPreview('/');
  const jump = e.target.closest('a[href^="#"]');
  if (jump && jump.closest('.ow-app')) {
    const el = document.getElementById(jump.getAttribute('href').slice(1));
    if (el) { e.preventDefault(); el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' }); }
  }
});

// Section outlines on the left follow the page as it scrolls.
let indexObserver = null;
function watchIndex(view) {
  if (indexObserver) indexObserver.disconnect();
  const links = $$('.pg-index a', view);
  if (!links.length || !('IntersectionObserver' in window)) return;
  const map = new Map(links.map(a => [a.getAttribute('href').slice(1), a]));
  const visible = new Set();
  indexObserver = new IntersectionObserver(entries => {
    entries.forEach(en => { if (en.isIntersecting) visible.add(en.target.id); else visible.delete(en.target.id); });
    const first = [...map.keys()].find(id => visible.has(id));
    if (first) links.forEach(a => a.classList.toggle('on', a === map.get(first)));
    if (first && first.startsWith('ws-') && !document.activeElement.closest('[id^="ws-"]')) lpSiteBlock(first.slice(3));
  }, { rootMargin: '-90px 0px -55% 0px' });
  map.forEach((a, id) => { const el = document.getElementById(id); if (el) indexObserver.observe(el); });
}

/* ---------- Publish, discard, preview ---------- */
async function publish() {
  if (!(await flushAll())) { toast(S.saveMsg || 'Fix the problem first.', true); return; }
  $$('[data-publish]').forEach(b => { b.disabled = true; b.textContent = 'Publishing\u2026'; });
  try {
    const r = await api('/api/publish', { action: 'publish' });
    S.status = r.status;
    S.live = clone(S.content);
    S.liveHours = clone(S.hours);
    closePreview();
    setSave('idle');
    toast('Published. The website is up to date.');
    if (r.squareNote) setTimeout(() => toast(r.squareNote, true), 2600);
    if (S.sqLoaded) loadSquare();
  } catch (err) {
    toast(err.message, true);
    $('[data-dock]').dataset.html = '';
    renderChrome();
  }
}

// Studio 1801 only. While it is on, nothing in the dashboard reaches the website.
async function practice(on) {
  const ok = await ask(on
    ? { title: 'Turn practice mode on?', text: 'Publish goes away, and nothing anyone changes here shows on the website until you turn it off.', ok: 'Turn it on', cancel: 'Go back' }
    : { title: 'Turn practice mode off?', text: `From then on, Publish and the sold out switches change the real website.${S.status.any ? ' The practice changes stay as a draft. To start clean, press Discard first.' : ''}`, ok: 'Turn it off', cancel: 'Keep it on' });
  if (!ok) return;
  try {
    S.status = (await api('/api/publish', { action: 'practice', on })).status;
    withPractice();
    if (S.view === 'orders') renderOrders();
    renderChrome();
    toast(on ? 'Practice mode is on.' : 'Practice mode is off. Changes can go on the website now.');
  } catch (err) { toast(err.message, true); }
}

async function discard() {
  const areas = changedAreas();
  const ok = await ask({
    title: 'Throw away your changes?',
    text: `${areas.length ? `Your edits to ${joinAnd(areas.map(a => AREA_NAMES[a]))} will be lost. ` : ''}The website stays exactly as it is now.`,
    ok: 'Discard changes', cancel: 'Keep editing', danger: true
  });
  if (!ok) return;
  clearTimeout(timers.content); clearTimeout(timers.hours);
  dirty.content = dirty.hours = false;
  try {
    const r = await api('/api/publish', { action: 'discard' });
    S.status = r.status;
    S.content = clone(S.live);
    S.hours = clone(S.liveHours);
    setSave('idle');
    closePreview();
    transition(() => RENDER[S.view](), 'fade');
    toast('Changes discarded. Nothing on the website changed.');
  } catch (err) { toast(err.message, true); }
}

async function openPreview(path = '/') {
  if (!(await flushAll())) { toast(S.saveMsg, true); return; }
  const box = $('[data-preview]');
  box.innerHTML = `<div class="pv-bar">
      <div class="pv-title"><strong>Preview</strong><span>Not live yet. This is how it will look once you publish.</span></div>
      <div class="pv-ctrl">
        <div class="seg" role="group" aria-label="Which page"><span class="seg-ink" aria-hidden="true"></span><button type="button" data-pv-page="/" aria-pressed="${path === '/'}">Home</button><button type="button" data-pv-page="/hours" aria-pressed="${path === '/hours'}">Hours page</button></div>
        <div class="seg" role="group" aria-label="Screen"><span class="seg-ink" aria-hidden="true"></span><button type="button" data-pv-size="desk" aria-pressed="true">Computer</button><button type="button" data-pv-size="phone" aria-pressed="false">Phone</button></div>
      </div>
      <div class="pv-act"><button type="button" class="btn text on-dark" data-pv-close>Back to editing</button>${S.status.practice ? '' : '<button type="button" class="btn light" data-publish>Publish</button>'}</div>
    </div>
    <div class="pv-stage" data-pv-stage><div class="pv-frame"><iframe title="Preview of the website" src="${path}?preview=1"></iframe></div></div>`;
  box.hidden = false;
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => requestAnimationFrame(() => { box.classList.add('open'); $$('.seg', box).forEach(segInk); }));
  setTimeout(() => $('[data-pv-close]', box).focus(), 80);
}

function segInk(seg) {
  const on = $('[aria-pressed="true"]', seg);
  const ink = $('.seg-ink', seg);
  if (!on || !ink) return;
  ink.style.width = `${on.offsetWidth}px`;
  ink.style.transform = `translateX(${on.offsetLeft}px)`;
}

function closePreview() {
  const box = $('[data-preview]');
  if (box.hidden) return;
  box.classList.remove('open');
  document.body.classList.remove('no-scroll');
  setTimeout(() => { box.hidden = true; box.innerHTML = ''; }, 320);
}

$('[data-preview]').addEventListener('click', e => {
  if (e.target.closest('[data-pv-close]')) return closePreview();
  const page = e.target.closest('[data-pv-page]');
  if (page) {
    $$('[data-pv-page]').forEach(b => b.setAttribute('aria-pressed', String(b === page)));
    segInk(page.closest('.seg'));
    const frame = $('iframe', e.currentTarget);
    frame.classList.add('loading');
    frame.onload = () => frame.classList.remove('loading');
    frame.src = `${page.dataset.pvPage}?preview=1`;
  }
  const size = e.target.closest('[data-pv-size]');
  if (size) {
    $$('[data-pv-size]').forEach(b => b.setAttribute('aria-pressed', String(b === size)));
    segInk(size.closest('.seg'));
    $('[data-pv-stage]').classList.toggle('phone', size.dataset.pvSize === 'phone');
  }
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !$('[data-modal]').hidden) return;
  if (!$('[data-sheet]').hidden) return closeSheet();
  if (!$('[data-preview]').hidden) closePreview();
});

/* ---------- Side sheet ---------- */
let sheet = null;
function openSheet(state, html) {
  sheet = state;
  const box = $('[data-sheet]');
  box.classList.remove('wide');
  box.innerHTML = html;
  box.hidden = false;
  $('[data-shade]').hidden = false;
  document.body.classList.add('no-scroll');
  requestAnimationFrame(() => requestAnimationFrame(() => { box.classList.add('open'); $('[data-shade]').classList.add('open'); }));
  $$('textarea', box).forEach(grow);
  setTimeout(() => { const f = $('input:not([type=file]):not([type=checkbox]), textarea', box); if (f && matchMedia('(hover: hover)').matches) f.focus({ preventScroll: true }); }, 380);
}

function closeSheet() {
  const box = $('[data-sheet]');
  if (box.hidden) return;
  if (sheet && (sheet.type === 'stock' || sheet.type === 'item')) setTimeout(() => rerenderMenu(), 60);
  clearTimeout(lp.itemTimer);
  lp.itemLive = false;
  if (lp.ready) { lp.last = ''; lpPushSoon(); }
  box.classList.remove('open');
  $('[data-shade]').classList.remove('open');
  document.body.classList.remove('no-scroll');
  setTimeout(() => { box.hidden = true; $('[data-shade]').hidden = true; box.innerHTML = ''; box.classList.remove('wide'); sheet = null; }, 380);
}
$('[data-shade]').addEventListener('click', closeSheet);

const sheetHead = (kicker, title) => `<header class="sh-head">
  <div><p class="sh-kicker">${esc(kicker)}</p><h2 id="sheet-title">${esc(title)}</h2></div>
  <button type="button" class="icon-btn" data-close-sheet aria-label="Close"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button>
</header>`;

/* ---------- New order alerts: a chime, a count in the tab title, and a desktop notice ---------- */
const ALERTS = 'gv-alerts';
const alerts = {
  on() { try { return localStorage.getItem(ALERTS) === 'on'; } catch { return false; } },
  set(v) { try { localStorage.setItem(ALERTS, v ? 'on' : 'off'); } catch {} },
  ctx: null,
  unread: 0,
  baseTitle: document.title
};
function wakeAudio() {
  if (!alerts.on()) return;
  try {
    alerts.ctx = alerts.ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (alerts.ctx.state === 'suspended') alerts.ctx.resume();
  } catch {}
}
// Browsers only allow sound after a tap, so any tap on the page unlocks it.
addEventListener('pointerdown', wakeAudio, { passive: true });
function chime() {
  const c = alerts.ctx;
  if (!c || c.state !== 'running') return;
  const t0 = c.currentTime + .02;
  [[880, 0], [1318.5, .16]].forEach(([f, d]) => {
    const o = c.createOscillator(); const g = c.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t0 + d);
    g.gain.linearRampToValueAtTime(.22, t0 + d + .015);
    g.gain.exponentialRampToValueAtTime(.0001, t0 + d + .9);
    o.connect(g).connect(c.destination); o.start(t0 + d); o.stop(t0 + d + 1);
  });
}
function setTitle() { document.title = alerts.unread ? `(${alerts.unread}) New order \u00b7 ${alerts.baseTitle}` : alerts.baseTitle; }
function clearUnread() { if (!document.hidden && alerts.unread) { alerts.unread = 0; setTitle(); } }
addEventListener('focus', clearUnread);
document.addEventListener('visibilitychange', clearUnread);
function announceOrders(fresh) {
  if (!fresh.length) return;
  if (document.hidden || !document.hasFocus()) { alerts.unread += fresh.length; setTitle(); }
  if (!alerts.on()) return;
  chime();
  if ('Notification' in window && Notification.permission === 'granted' && (document.hidden || !document.hasFocus())) {
    const o = fresh[0];
    const body = fresh.length > 1 ? `${fresh.length} new pickup orders.` : `${o.customer.name}, ${money(orderTotal(o))}, ${prettyDate(o.pickup.date, { weekday: 'short', month: 'short', day: 'numeric' })}${o.pickup.timeLabel ? ` at ${o.pickup.timeLabel}` : ''}`;
    try {
      const n = new Notification(fresh.length > 1 ? 'New orders' : 'New order', { body, tag: 'gv-order', icon: '/favicon-64.png' });
      n.onclick = () => { focus(); n.close(); };
    } catch {}
  }
}
function alertLabel() { return alerts.on() ? 'Alerts on' : 'Turn on alerts'; }
async function toggleAlerts(btn) {
  if (alerts.on()) {
    alerts.set(false);
    toast('Order alerts are off on this device.');
  } else {
    alerts.set(true);
    wakeAudio();
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch {} }
    chime();
    const blocked = 'Notification' in window && Notification.permission === 'denied';
    toast(blocked ? 'Chime is on. Pop up notices are blocked in this browser\u2019s settings.' : 'Alerts on. You\u2019ll hear a chime when an order comes in.');
  }
  btn.textContent = alertLabel();
  btn.classList.toggle('is-on', alerts.on());
  btn.setAttribute('aria-pressed', String(alerts.on()));
}

/* ---------- Review texts ---------- */
// Off for now (Dec 28, 2026). Set to true to bring back the buttons and the texts lined up after pickup.
const REVIEW_TEXTS = false;
// After an order is picked up, a thank-you text asking for a review is lined up. When it is due, it shows at the top of
// Orders and one tap opens Messages with the text filled in. (Sending by itself needs a texting service, not set up.)
const RV_KEY = 'gv-reviews';
const RV_DEFAULT = {
  // Their Google listing ("Vera's Bakery GVB", 416 N Stonestreet Ave, Rockville).
  on: true, link: 'ChIJ6VCkPXbNt4kRowiu03PpEuM', delay: 60, subject: 'Thank you for your order, {name}',
  msg: "Hi {name}, thank you for picking up your order from Grandma Vera's! If you enjoyed it, would you leave us a quick review on Google? {link}",
  log: {}
};
const RV_DELAYS = [[0, 'Right away'], [60, 'An hour after pickup'], [180, 'Three hours after pickup'], [-1, 'The next morning at 10']];
const rv = {
  get() {
    try {
      const v = { ...RV_DEFAULT, ...JSON.parse(localStorage.getItem(RV_KEY) || '{}') };
      // Earlier default wordings move to the current one.
      if (!v.link) v.link = RV_DEFAULT.link;
      if (/Tap here to tell us: \{link\}$|a quick review would mean a lot to our family: \{link\}$/.test(v.msg)) v.msg = RV_DEFAULT.msg;
      return v;
    } catch { return { ...RV_DEFAULT }; }
  },
  set(v) { try { localStorage.setItem(RV_KEY, JSON.stringify(v)); } catch {} }
};
const firstName = o => String(o.customer.name || '').trim().split(/\s+/)[0] || 'there';
// {link} is the bakery's own rating page for this order; the Google link sits on that page.
const rvPage = o => `${SITE_ORIGIN}/review?o=${encodeURIComponent(o.id || 'GV-SAMPLE')}&n=${encodeURIComponent(firstName(o))}`;
// With a Google link saved, the text goes straight to Google's review box. Without one, it goes to the bakery's rating page.
const rvGoogle = v => (/^ChIJ[\w-]{10,}$/.test(v || '') ? `https://search.google.com/local/writereview?placeid=${v}` : v || '');
const rvText = (o, cfg = rv.get()) => cfg.msg.replace(/\{name\}/g, firstName(o)).replace(/\{link\}/g, cfg.link ? rvGoogle(cfg.link) : rvPage(o));
const rvRating = id => allRatings()[id] || null;
const rvHref = o => `sms:${String(o.customer.phone).replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(rvText(o))}`;

function rvDue(delay, from = Date.now()) {
  if (delay >= 0) return from + delay * 60000;
  const d = new Date(from); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0);
  return d.getTime();
}
function rvSchedule(o) {
  if (!REVIEW_TEXTS) return;
  const cfg = rv.get();
  if (!cfg.on || cfg.log[o.id]) return;
  cfg.log[o.id] = { due: rvDue(cfg.delay) };
  rv.set(cfg);
}
function rvUnschedule(id) {
  const cfg = rv.get();
  if (cfg.log[id] && !cfg.log[id].sent) { delete cfg.log[id]; rv.set(cfg); }
}
function rvMark(id, how) {
  const cfg = rv.get();
  cfg.log[id] = { ...(cfg.log[id] || {}), [how]: Date.now() };
  rv.set(cfg);
}
function rvReady() {
  if (!REVIEW_TEXTS) return [];
  const cfg = rv.get(); const now = Date.now();
  return S.orders.filter(o => { const l = cfg.log[o.id]; return l && !l.sent && !l.skipped && l.due <= now && o.status === 'picked-up'; });
}
function rvLine(o) {
  const r = rvRating(o.id);
  if (r) return `<p class="tk-rv rated"><span class="tk-stars" aria-label="${r.stars} out of 5 stars">${'\u2605'.repeat(r.stars)}<i>${'\u2605'.repeat(5 - r.stars)}</i></span>${r.note ? ` <q>${esc(r.note)}</q>` : ''}</p>`;
  const l = rv.get().log[o.id];
  if (!REVIEW_TEXTS || !l || o.status !== 'picked-up') return '';
  const txt = l.sent ? 'Review text sent' : l.skipped ? 'Review text skipped' : l.due <= Date.now() ? 'Review text ready to send' : `Review text at ${clock(new Date(l.due))}${new Date(l.due).toDateString() !== new Date().toDateString() ? ' tomorrow' : ''}`;
  return `<p class="tk-rv${l.sent ? ' done' : ''}">${esc(txt)}</p>`;
}
function rvReadyHTML() {
  const list = rvReady();
  if (!list.length) return '';
  return `<section class="rv-ready" aria-label="Review texts to send">
    <div class="rv-head"><h2>${list.length === 1 ? 'A review text is ready' : `${list.length} review texts are ready`}</h2><p>One tap opens Messages or email with the thank-you note filled in.</p></div>
    <ul>${list.map(o => `<li><span class="rv-who"><strong>${esc(o.customer.name)}</strong><small>${esc(o.customer.phone)}, picked up ${esc(prettyDate(o.pickup.date, { weekday: 'short', month: 'short', day: 'numeric' }))}</small></span>
      <span class="rv-acts"><button type="button" class="btn text sm" data-rv-skip="${esc(o.id)}">Skip</button>${o.customer.email ? `<a class="btn soft sm" href="${esc(rvMail(o))}" data-rv-send="${esc(o.id)}">Send email</a>` : ''}<a class="btn primary sm" href="${esc(rvHref(o))}" data-rv-send="${esc(o.id)}">Send text</a></span></li>`).join('')}</ul>
  </section>`;
}
function rvRefresh() { const box = $('[data-rv-ready]'); if (box) box.innerHTML = rvReadyHTML(); }

// Email version: same words, a subject, and his name at the bottom.
const rvSubject = (o, cfg = rv.get()) => (cfg.subject || RV_DEFAULT.subject).replace(/\{name\}/g, firstName(o));
const rvMailBody = (o, cfg = rv.get()) => `${rvText(o, cfg)}\n\nNathaniel\nGrandma Vera's Bakery`;
const rvMail = o => `mailto:${o.customer.email}?subject=${encodeURIComponent(rvSubject(o))}&body=${encodeURIComponent(rvMailBody(o))}`;
const linkify = t => esc(t).replace(/(https?:\/\/\S+)/g, '<u>$1</u>');

function rvPreviewHTML(o, cfg, mode) {
  if (mode === 'email') {
    return `<div class="pvm-mail">
      <div class="pvm-mail-head"><p><span>From</span>Grandma Vera's Bakery</p><p><span>To</span>${esc(o.customer.name)}${o.customer.email ? ` &lt;${esc(o.customer.email)}&gt;` : ''}</p><p class="pvm-subj">${esc(rvSubject(o, cfg))}</p></div>
      <div class="pvm-mail-body">${linkify(rvMailBody(o, cfg)).replace(/\n/g, '<br>')}</div>
    </div>`;
  }
  // A real iPhone screen (393 x 852 points), drawn like Messages, then scaled down to fit.
  const t = clock(new Date());
  const sig = '<svg viewBox="0 0 18 12" width="18" height="12"><rect x="0" y="8" width="3" height="4" rx=".8"/><rect x="5" y="5.5" width="3" height="6.5" rx=".8"/><rect x="10" y="3" width="3" height="9" rx=".8"/><rect x="15" y="0" width="3" height="12" rx=".8"/></svg>';
  const wifi = '<svg viewBox="0 0 16 12" width="16" height="12"><path d="M8 11.4l2.3-2.6a3.3 3.3 0 0 0-4.6 0z"/><path d="M3.9 6.9a5.9 5.9 0 0 1 8.2 0l1.3-1.5a7.9 7.9 0 0 0-10.8 0z" /><path d="M1.2 4a9.7 9.7 0 0 1 13.6 0L16 2.6a11.6 11.6 0 0 0-16 0z"/></svg>';
  const batt = '<svg viewBox="0 0 27 13" width="27" height="13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" fill="none" stroke="currentColor" opacity=".38"/><rect x="2" y="2" width="20" height="9" rx="2"/><path d="M25 4.5v4c.8-.3 1.3-1.1 1.3-2s-.5-1.7-1.3-2z" opacity=".4"/></svg>';
  return `<div class="ip-fit"><div class="ip">
    <div class="ip-screen">
      <div class="ip-status"><span class="ip-time">${esc(t.replace(/\s?[AP]M$/i, ''))}</span><span class="ip-island"></span><span class="ip-icons">${sig}${wifi}${batt}</span></div>
      <div class="ip-nav">
        <span class="ip-back"><svg viewBox="0 0 12 20" width="12" height="20"><path d="M10 2L2 10l8 8" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
        <div class="ip-who"><span class="ip-avatar"><img src="/logo.png" alt=""></span><span class="ip-name">Grandma Vera's<svg viewBox="0 0 8 12" width="6" height="9"><path d="M1.5 1.5L6 6l-4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></span></div>
        <span class="ip-video"><svg viewBox="0 0 26 18" width="26" height="18"><rect x="1" y="2" width="16" height="14" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M18.5 7.3l5-3.1v9.6l-5-3.1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg></span>
      </div>
      <div class="ip-thread">
        <p class="ip-stamp"><b>Text Message</b><br>Today ${esc(t)}</p>
        <p class="ip-bubble">${linkify(rvText(o, cfg))}</p>
      </div>
      <div class="ip-compose">
        <span class="ip-plus"><svg viewBox="0 0 16 16" width="16" height="16"><path d="M8 2v12M2 8h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>
        <span class="ip-field">Text Message<svg viewBox="0 0 14 20" width="12" height="18"><rect x="4" y="1" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M1.5 9a5.5 5.5 0 0 0 11 0M7 14.5V18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></span>
      </div>
      <span class="ip-home"></span>
    </div>
  </div></div>`;
}

function openReviewSheet() {
  const cfg = rv.get();
  const sample = S.orders.find(o => o.status !== 'cancelled') || { id: 'GV-SAMPLE', customer: { name: 'Maria Alvarez', phone: '', email: 'maria@example.com' } };
  let mode = 'text';
  openSheet({ type: 'reviews' }, `<form class="sh-form" data-rv-form novalidate>
    ${sheetHead('Reviews', 'Review texts')}
    <div class="sh-body rv-cols">
      <div class="rv-fields">
        <label class="check"><input type="checkbox" name="on"${cfg.on ? ' checked' : ''}><span>Ask for a review after pickup<small>When you mark an order Picked up, a thank-you message is lined up. It goes by text, or by email when they left one.</small></span></label>
        <div class="f"><label class="lbl" for="rv-link">Your Google review link</label><span class="sub">The message links straight to Google's review box. Paste the link from Google Business Profile ("Ask for reviews"), or just the Place ID.</span><input class="fld" id="rv-link" name="link" type="text" value="${esc(cfg.link)}" placeholder="https://g.page/r/... or ChIJ..."></div>
        <div class="f"><label class="lbl" for="rv-delay">When to send</label><select class="fld" id="rv-delay" name="delay">${RV_DELAYS.map(([v, t]) => `<option value="${v}"${cfg.delay === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="f"><label class="lbl" for="rv-msg">The message</label><span class="sub">{name} becomes their first name, {link} the Google review link</span><textarea class="fld serif" id="rv-msg" name="msg" rows="4" data-grow>${esc(cfg.msg)}</textarea></div>
        <div class="f"><label class="lbl" for="rv-subj">Email subject</label><input class="fld" id="rv-subj" name="subject" value="${esc(cfg.subject || RV_DEFAULT.subject)}"></div>
        <p class="ow-err" data-sheet-err></p>
      </div>
      <aside class="rv-pv">
        <div class="rv-pv-tabs" role="group" aria-label="Preview"><button type="button" data-pvm="text" aria-pressed="true">Text message</button><button type="button" data-pvm="email" aria-pressed="false">Email</button></div>
        <div class="rv-pv-stage" data-pvm-stage>${rvPreviewHTML(sample, cfg, mode)}</div>
        <p class="rv-pv-note">How ${esc(firstName(sample))} would see it.</p>
      </aside>
    </div>
    <footer class="sh-foot"><span></span><span class="row-btns"><button type="button" class="btn text" data-close-sheet>Cancel</button><button type="submit" class="btn primary">Save</button></span></footer>
  </form>`);
  $('[data-sheet]').classList.add('wide');
  const form = $('[data-rv-form]');
  requestAnimationFrame(() => $$('textarea[data-grow]', form).forEach(grow));
  const draw = () => {
    const f = form.elements;
    const tmp = { ...cfg, link: f.link.value.trim(), msg: f.msg.value, subject: f.subject.value };
    $('[data-pvm-stage]').innerHTML = rvPreviewHTML(sample, tmp, mode);
  };
  form.addEventListener('input', draw);
  form.addEventListener('click', e => {
    const t = e.target.closest('[data-pvm]');
    if (!t) return;
    mode = t.dataset.pvm;
    $$('[data-pvm]', form).forEach(b => b.setAttribute('aria-pressed', String(b === t)));
    draw();
  });
}

// Check every half minute for texts that just became due.
let rvSeen = new Set();
setInterval(() => {
  if (!S.orders) return;
  const ready = rvReady();
  const fresh = ready.filter(o => !rvSeen.has(o.id));
  ready.forEach(o => rvSeen.add(o.id));
  if (fresh.length) {
    toast(fresh.length === 1 ? `Review text ready for ${fresh[0].customer.name}.` : `${fresh.length} review texts are ready.`);
    if (typeof chime === 'function' && alerts.on()) chime();
  }
  if (S.view === 'orders') { rvRefresh(); $$('.tk').forEach(t => { const o = S.orders.find(x => x.id === t.dataset.order); const old = $('.tk-rv', t); if (o && old) old.outerHTML = rvLine(o); }); }
}, 30000);

/* ---------- Reviews tab ---------- */
// Ratings customers leave on the bakery's rating page, with replies he can save and text or email back.
// Google reviews come in once his Google account is connected (needs Google's approval, not set up yet).
// Replies are saved with the website's data, not in this browser.
async function saveReply(id, text) { S.replies = (await api('/api/review', { op: 'reply', id, text })).replies; }
// Real ratings come from the sheet (Ratings tab); demo samples sit in this browser until removed.
const sampleRatings = () => { try { return JSON.parse(localStorage.getItem('gv-sample-ratings') || '{}'); } catch { return {}; } };
const allRatings = () => ({ ...sampleRatings(), ...(S.ratingsMap || {}) });
async function loadRatings() {
  try {
    const r = await api('/api/review?all=1');
    S.ratingsMap = Object.fromEntries((r.ratings || []).map(x => [x.id, x]));
    S.replies = r.replies || {};
  } catch { S.ratingsMap = S.ratingsMap || {}; }
}
const starRow = n => `<span class="tk-stars" aria-label="${n} out of 5 stars">${'\u2605'.repeat(n)}<i>${'\u2605'.repeat(5 - n)}</i></span>`;
let rvwFilter = 'all';

// Demo: a few sample ratings so the tab shows how it works. Marked "Sample" and removable.
const SAMPLES = [
  ['Sofia', 5, 'The pão de queijo was still warm when we got home. We finished the whole bag in the car.', 1, '6 Pão de queijo'],
  ['Daniel', 5, 'Beef empanadas are the best I have had outside of Buenos Aires. Pickup took one minute.', 2, '4 Empanada, Ground beef and potato'],
  ['Grace', 4, 'Lovely scones. Would love a bigger size for the coffee cake.', 4, '2 Scone, Blueberry, 1 Blueberry coffee cake'],
  ['Marcus', 5, '', 6, '1 Brazilian fish stew'],
  ['Lena', 3, 'Churros were good but a little soft by the time we ate them.', 9, '3 Churros']
];
function seedSamples() {
  try {
    if (localStorage.getItem('gv-samples-cleared') || Object.keys(sampleRatings()).length) return;
    const out = {};
    SAMPLES.forEach(([name, stars, note, daysAgo, what], i) => {
      out[`GV-SMPL${i}`] = { stars, note, at: new Date(Date.now() - daysAgo * 864e5).toISOString(), sample: true, name, what };
    });
    localStorage.setItem('gv-sample-ratings', JSON.stringify(out));
  } catch {}
}
function clearSamples() {
  try { localStorage.removeItem('gv-sample-ratings'); localStorage.setItem('gv-samples-cleared', '1'); } catch {}
  Object.keys(S.replies).filter(k => k.startsWith('GV-SMPL')).forEach(k => saveReply(k, '').catch(() => {}));
}

function reviewList() {
  const rp = S.replies;
  return Object.entries(allRatings()).map(([id, r]) => {
    const o = S.orders.find(x => x.id === id);
    return { id, ...r, order: o || null, name: o ? o.customer.name : r.name || 'A customer', reply: rp[id] || null };
  }).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

function reviewCard(r) {
  const o = r.order;
  const what = o ? o.items.map(i => `${i.qty} ${i.name}`).join(', ') : r.what || '';
  return `<article class="rvw-card" data-rid="${esc(r.id)}">
    <header><div><h3>${esc(r.name)}</h3><p>${starRow(r.stars)}<span>${esc(prettyDate(String(r.at).slice(0, 10), { month: 'short', day: 'numeric' }))}</span></p></div><span class="rvw-src${r.sample ? ' sample' : ''}">${r.sample ? 'Sample' : 'Rating page'}</span></header>
    ${r.note ? `<blockquote>${esc(r.note)}</blockquote>` : '<p class="rvw-none">No comment, just the stars.</p>'}
    ${what ? `<p class="rvw-what">${esc(what)}</p>` : ''}
    ${r.reply ? `<div class="rvw-reply"><span>Your reply</span><p>${esc(r.reply.text)}</p>
        <div class="row-btns"><button type="button" class="btn text sm" data-rp-edit>Edit</button>${o && o.customer.email ? `<a class="btn soft sm" href="${esc(`mailto:${o.customer.email}?subject=${encodeURIComponent(`Thank you, ${firstName(o)}`)}&body=${encodeURIComponent(r.reply.text)}`)}">Email it</a>` : ''}${o ? `<a class="btn soft sm" href="${esc(`sms:${String(o.customer.phone).replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(r.reply.text)}`)}">Text it</a>` : ''}</div></div>`
      : `<div class="rvw-write"><textarea class="fld serif" rows="2" data-grow data-rp-text placeholder="Write a reply${o ? ` to ${esc(firstName(o))}` : ''}">${''}</textarea><button type="button" class="btn primary sm" data-rp-save>Save reply</button></div>`}
  </article>`;
}

function renderReviews() {
  seedSamples();
  const list = reviewList();
  const n = list.length;
  const avg = n ? list.reduce((s, r) => s + r.stars, 0) / n : 0;
  const open = list.filter(r => !r.reply).length;
  const shown = rvwFilter === 'open' ? list.filter(r => !r.reply) : list;
  V('reviews').innerHTML = `
  <div class="pg-head"><h1 class="pg-title">Reviews</h1>${REVIEW_TEXTS ? '<div class="pg-actions"><button type="button" class="btn soft" data-rv-settings>Review texts</button></div>' : ''}</div>
  <p class="pg-lede">${n ? `${avg.toFixed(1)} out of 5 from ${plural(n, 'rating')}${open ? `, ${open} waiting for a reply` : ', all replied to'}.` : 'What customers say after they pick up. Ratings land here the moment they send them.'}</p>
  <div class="rvw">
    <aside class="rvw-side">
      <section class="rvw-sum">
        <p class="rvw-avg">${n ? avg.toFixed(1) : '0.0'}<small>out of 5</small></p>
        ${starRow(Math.round(avg))}
        <ul>${[5, 4, 3, 2, 1].map(s => { const c = list.filter(r => r.stars === s).length; return `<li><span>${s}</span><i><b style="width:${n ? Math.round(c / n * 100) : 0}%"></b></i><em>${c}</em></li>`; }).join('')}</ul>
      </section>
      <section class="rvw-google">
        <h2>Google reviews <span class="soon">coming soon</span></h2>
        <p>Connect the bakery's Google account to see Google reviews here and reply to them without leaving the dashboard.</p>
        <button type="button" class="btn soft" disabled aria-disabled="true">Connect Google</button>
      </section>
    </aside>
    <div class="rvw-main">
      <div class="rvw-filter" role="group" aria-label="Which ratings"><button type="button" data-rvw-f="all" aria-pressed="${rvwFilter === 'all'}">All<span>${n}</span></button><button type="button" data-rvw-f="open" aria-pressed="${rvwFilter === 'open'}">Needs a reply<span>${open}</span></button>${list.some(r => r.sample) ? '<button type="button" class="rvw-clear" data-rvw-clear>Remove samples</button>' : ''}</div>
      ${shown.length ? shown.map(reviewCard).join('') : `<div class="or-empty"><p>${n ? 'Every rating has a reply.' : 'No ratings yet.'}</p><small>${n ? 'Nice work.' : REVIEW_TEXTS ? 'When a customer picks up, the review text asks them how it was. Their stars and comment show up here.' : 'Stars and comments from customers show up here.'}</small></div>`}
    </div>
  </div>`;
  $$('[data-grow]', V('reviews')).forEach(grow);
}

V('reviews').addEventListener('click', async e => {
  if (e.target.closest('[data-rv-settings]')) return openReviewSheet();
  if (e.target.closest('[data-rvw-clear]')) { clearSamples(); transition(renderReviews, 'fade'); toast('Sample ratings removed.'); return; }
  const f = e.target.closest('[data-rvw-f]');
  if (f) { rvwFilter = f.dataset.rvwF; transition(renderReviews, 'fade'); return; }
  const card = e.target.closest('[data-rid]');
  if (!card) return;
  const id = card.dataset.rid;
  if (e.target.closest('[data-rp-save]')) {
    const text = $('[data-rp-text]', card).value.trim();
    if (!text) { toast('Write the reply first.', true); return; }
    try { await saveReply(id, text); } catch (err) { toast(err.message, true); return; }
    transition(renderReviews, 'fade');
    toast('Reply saved. Text or email it from the card.');
  }
  if (e.target.closest('[data-rp-edit]')) {
    const old = S.replies[id];
    S.replies = { ...S.replies }; delete S.replies[id]; // the saved one stays until he saves the new words
    renderReviews();
    const t = $(`[data-rid="${id}"] [data-rp-text]`); if (t) { t.value = old ? old.text : ''; grow(t); t.focus(); }
  }
});
V('reviews').addEventListener('input', e => { if (e.target.matches('[data-grow]')) grow(e.target); });
// A rating sent from the rating page in another tab shows up here without a reload.
addEventListener('storage', e => { if (e.key === 'gv-sample-ratings' && S.view === 'reviews') renderReviews(); });

/* ---------- Practice orders ---------- */
// Made-up orders shown while practice mode is on, so the owner can try the buttons. They live only in this open tab: they
// are never saved with the real orders, never count toward limits, and are gone when practice mode is turned off.
const isPractice = id => /^GV-PRAC/.test(id || '');
function keepPractice({ id, status, action }) {
  Login.keep('practice', { ...(Login.kept('practice') || {}), [id]: action === 'delete' ? 'deleted' : status });
  return { id, status };
}
function practiceOrders() {
  if (!S.status.practice || !S.content || !S.hours) return [];
  const today = todayYMD();
  const done = Login.kept('practice') || {};
  const spots = pickupSpots(S.hours);
  const days = upcomingDates(S.hours, 'kitchen', 2);
  const market = spots.find(p => p.market);
  const marketDay = market && upcomingDates(S.hours, market.id, 1)[0];
  const open = spotWindow(S.hours, 'kitchen', today) ? today : days[0];
  const next = days.find(d => d !== open);
  const names = allItemsOf(S.content);
  const line = ([id, qty, serve]) => {
    const it = names.find(x => x.id === id);
    if (!it || !it.sizes.length) return null;
    const way = serveOptions(it).length > 1 ? serve || 'hot' : '';
    return priceLine(it.flavors && it.flavors.length ? `${id}.${it.flavors[0].id}` : id, it.sizes[0].id, qty, S.content.menu, way);
  };
  const some = n => names.filter(x => x.id && x.sizes.length).slice(n, n + 2).map((x, i) => [x.id, i + 1]);
  return [
    ['A', 'new', open, 'kitchen', '10:00', 'Maria', [['empanadas', 6], ['pao-de-queijo', 4]], 'Can you cut the empanadas in half?'],
    ['B', 'new', open, 'kitchen', '11:30', 'James', [['churros', 3], ['scones', 2]], ''],
    ['C', 'picked-up', open, 'kitchen', '09:30', 'Priya', [['chocolate-chip-cookie', 6]], ''],
    ['D', 'new', next, 'kitchen', '12:00', 'Daniel', [['empanadas', 12, 'frozen'], ['apple-turnover', 2]], 'Frozen ones are for later this week.'],
    ['E', 'new', marketDay, market && market.id, market && market.market.from, 'Sofia', [['churros', 4], ['pao-de-queijo', 6]], '']
  ].map(([k, status, date, spot, time, name, want, notes], n) => {
    const items = (want.map(line).filter(Boolean).length ? want : some(n)).map(line).filter(Boolean);
    const id = `GV-PRAC${k}`;
    if (!date || !items.length || done[id] === 'deleted') return null;
    const p = spots.find(x => x.id === spot);
    return {
      id, practice: true, status: done[id] || status, createdAt: new Date().toISOString(), payment: 'Paid online',
      customer: { name, phone: `240-555-010${n + 1}` },
      pickup: { spot, place: p.label, address: p.detail, date, time, timeLabel: fmtTime(time), window: spotWindow(S.hours, spot, date) || '' },
      items, total: items.reduce((a, i) => a + i.total, 0), notes
    };
  }).filter(Boolean);
}
const withPractice = () => { S.orders = [...S.realOrders, ...practiceOrders()]; };

/* ---------- Orders ---------- */
async function loadOrders(announce = false) {
  try {
    const res = await api(`/api/orders${S.ordersV && announce ? `?v=${S.ordersV}` : ''}`);
    S.checkedAt = new Date();
    if (res.same) return;
    S.ordersV = res.v || 0;
    const list = res.orders || [];
    if (announce) {
      const fresh = list.filter(o => !S.seen.has(o.id) && o.status === 'new');
      if (fresh.length === 1) toast(`New order from ${fresh[0].customer.name}.`);
      else if (fresh.length > 1) toast(`${fresh.length} new orders came in.`);
      announceOrders(fresh);
    }
    // Picked up in his Square app: line up the review text here too.
    const before = new Map(S.orders.map(o => [o.id, o.status]));
    list.forEach(o => { if (before.has(o.id) && before.get(o.id) !== 'picked-up' && o.status === 'picked-up') rvSchedule(o); });
    S.realOrders = list;
    withPractice();
    list.forEach(o => S.seen.add(o.id));
  } catch (err) { toast(err.message, true); }
}

function orderDays() {
  const today = todayYMD();
  const days = new Set([today]);
  S.orders.forEach(o => { if (o.pickup.date >= today) days.add(o.pickup.date); });
  return [...days].sort();
}

function defaultDay() {
  const today = todayYMD();
  const open = S.orders.filter(o => o.pickup.date >= today && waiting(o)).map(o => o.pickup.date).sort();
  return open[0] || today;
}

function pickupWindows(d) {
  const h = S.liveHours;
  const out = [];
  const k = h.kitchen.days[dayKey(d)];
  if (k && k.open) out.push(`Kitchen pickup ${fmtRange(k.from, k.to)}`);
  for (const m of h.markets.filter(x => x.day === dayKey(d))) out.push(`${m.name} ${fmtRange(m.from, m.to)}`);
  return out;
}

const waiting = o => o.status === 'new' || o.status === 'ready';
function actionsFor(o) {
  const b = (status, label, cls) => `<button type="button" class="btn ${cls}" data-status="${status}" data-id="${esc(o.id)}">${label}</button>`;
  if (waiting(o)) return b('cancelled', 'Cancel', 'text sm') + b('picked-up', 'Picked up', 'primary sm');
  if (o.status === 'picked-up') return b('new', 'Undo', 'text sm');
  return `<button type="button" class="btn text sm danger-text" data-delete-order="${esc(o.id)}">Delete</button>` + b('new', 'Restore', 'soft sm');
}

function ticket(o, { state = false } = {}) {
  const phone = String(o.customer.phone || '');
  const where = o.pickup.timeLabel && !state ? o.pickup.place : [o.pickup.place, o.pickup.timeLabel || o.pickup.window].filter(Boolean).join(', ');
  return `<article class="tk s-${esc(o.status)}" style="--vtn: tk-${esc(o.id)}" data-order="${esc(o.id)}">
    <header class="tk-head">
      <h4>${esc(o.customer.name)}</h4>
      ${state ? `<span class="tk-state s-${esc(o.status)}">${STATE[o.status] || 'Waiting'}</span>` : o.pickup.timeLabel ? `<span class="tk-time">${esc(o.pickup.timeLabel)}</span>` : `<span class="tk-code">${esc(o.id)}</span>`}
    </header>
    <p class="tk-sub"><a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${esc(phone)}</a>${o.customer.email ? `<a href="mailto:${esc(o.customer.email)}">${esc(o.customer.email)}</a>` : ''}<span>${esc(where)}</span>${o.practice ? '<span class="tk-prac">Practice order, not a real one</span>' : ''}</p>
    <span class="tk-tear" aria-hidden="true"></span>
    <ul class="tk-items">${(o.items || []).map(i => `<li><b>${i.qty}</b><span class="n">${esc(i.name)}${i.size ? ` <em>${esc(i.size.toLowerCase())}</em>` : ''}${i.serve ? ` <em class="sv sv-${esc(i.serve)}">${esc(SERVE[i.serve] || i.serve)}</em>` : ''}</span><span class="l" aria-hidden="true"></span><span class="p">${money(i.total)}</span></li>`).join('')}</ul>
    ${o.notes ? `<p class="tk-note">${esc(o.notes)}</p>` : ''}
    ${o.refund && !o.refund.full ? `<p class="tk-note">${money(o.refund.amount)} was refunded in Square. The order is still on.</p>` : ''}
    ${rvLine(o)}
    <footer class="tk-foot">
      <p class="tk-total${o.payment === 'Paid online' ? ' paid' : ''}"><small>${o.refund ? (o.refund.full ? 'Refunded' : 'Partly refunded') : o.payment === 'Paid online' ? 'Paid online' : 'Pay at pickup'}</small><strong>${money(orderTotal(o))}</strong></p>
      <div class="tk-acts">${actionsFor(o)}</div>
    </footer>
  </article>`;
}

function bakeList(list) {
  const counts = new Map();
  for (const o of list) for (const i of o.items || []) {
    const k = `${i.name}${i.size ? `, ${i.size.toLowerCase()}` : ''}${i.serve ? `, ${(SERVE[i.serve] || i.serve).toLowerCase()}` : ''}`;
    counts.set(k, (counts.get(k) || 0) + i.qty);
  }
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  return `<ul class="bake">${[...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => `<li><b>${n}</b><span>${esc(k)}</span></li>`).join('')}</ul>
    <p class="bake-sum">${plural(total, 'piece')} in all</p>`;
}

function dayTab(d) {
  const n = S.orders.filter(o => o.pickup.date === d && o.status !== 'cancelled').length;
  const todo = S.orders.filter(o => o.pickup.date === d && waiting(o)).length;
  const rel = relDay(d);
  return `<button type="button" data-day="${d}" aria-pressed="${S.day === d && !S.query}">
    <span class="d-rel">${esc(rel === 'Today' || rel === 'Tomorrow' ? rel : prettyDate(d, { weekday: 'short' }))}${todo ? '<i class="todo"></i>' : ''}</span>
    <span class="d-num">${esc(prettyDate(d, { day: 'numeric' }))}<small>${esc(prettyDate(d, { month: 'short' }))}</small></span>
    <span class="d-n">${n ? plural(n, 'order') : 'None yet'}</span>
  </button>`;
}

function dayView(d) {
  const day = S.orders.filter(o => o.pickup.date === d);
  const live = day.filter(o => o.status !== 'cancelled');
  const owed = live.filter(o => o.status !== 'picked-up' && o.payment !== 'Paid online').reduce((s, o) => s + orderTotal(o), 0);
  const windows = pickupWindows(d);
  const facts = [windows.length ? windows.join(' and ') : 'No pickup hours this day'];
  if (live.length) facts.push(plural(live.length, 'order'));
  if (owed) facts.push(`${money(owed)} to collect`);
  const rel = relDay(d);
  return `<div class="or-day">
    <div class="or-col">
      <div class="or-dayline"><h2>${esc(prettyDate(d, { weekday: 'long' }))} <em>${esc(prettyDate(d, { month: 'long', day: 'numeric' }))}</em></h2><p>${facts.map(esc).join('<i>\u00b7</i>')}</p></div>
      ${day.length ? GROUPS.map(([s, label]) => {
        const g = day.filter(o => (s === 'new' ? waiting(o) : o.status === s)).sort((a, b) => String(a.pickup.time || '99').localeCompare(String(b.pickup.time || '99')));
        if (!g.length) return '';
        return `<section class="or-group g-${s}"><h3><i aria-hidden="true"></i>${label}<span>${g.length}</span></h3><div class="tk-grid">${g.map(o => ticket(o)).join('')}</div></section>`;
      }).join('') : `<div class="or-empty"><p>No pickups ${rel === 'Today' ? 'today' : rel === 'Tomorrow' ? 'tomorrow' : `on ${esc(rel)}`} yet.</p><small>When a customer orders on the website, it lands here right away.</small></div>`}
    </div>
    ${live.length ? `<aside class="or-bake"><h3>To bake</h3><p class="bake-for">for ${esc(rel === 'Today' || rel === 'Tomorrow' ? rel.toLowerCase() : rel)}</p>${bakeList(live)}</aside>` : ''}
  </div>`;
}

function listView(list, empty, desc = false) {
  if (!list.length) return `<div class="or-empty"><p>${esc(empty)}</p></div>`;
  const dates = [...new Set(list.map(o => o.pickup.date))].sort();
  if (desc) dates.reverse();
  return dates.map(d => `<section class="or-group plain"><h3>${esc(longDate(d))}<span>${list.filter(o => o.pickup.date === d).length}</span></h3>
    <div class="tk-grid">${list.filter(o => o.pickup.date === d).map(o => ticket(o, { state: true })).join('')}</div></section>`).join('');
}

function orderBody() {
  const q = S.query.trim().toLowerCase();
  if (q) {
    const hits = S.orders.filter(o => [o.customer.name, o.customer.phone, String(o.customer.phone).replace(/\D/g, ''), o.id, o.pickup.place, ...(o.items || []).map(i => i.name)].join(' ').toLowerCase().includes(q));
    return `<p class="or-found">${hits.length ? `${plural(hits.length, 'order')} found` : ''}</p>${listView(hits, `Nothing matches \u201c${S.query.trim()}\u201d.`)}`;
  }
  if (S.day === 'past') {
    const past = S.orders.filter(o => o.pickup.date < todayYMD());
    return `<div class="or-dayline"><h2>Last 30 days</h2><p>${past.length ? `${plural(past.length, 'order')}, newest first` : 'Nothing yet'}</p></div>${listView(past, 'No orders in the last 30 days.', true)}`;
  }
  return dayView(S.day);
}

function moveStripInk(animate = true) {
  const strip = $('[data-strip]');
  if (!strip || strip.closest('[hidden]')) return;
  const ink = $('[data-strip-ink]', strip);
  const on = $('[aria-pressed="true"]', strip);
  if (!on) { ink.style.opacity = '0'; return; }
  if (!animate) ink.classList.add('still');
  ink.style.opacity = '1';
  ink.style.width = `${on.offsetWidth}px`;
  ink.style.height = `${on.offsetHeight}px`;
  ink.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
  if (!animate) requestAnimationFrame(() => requestAnimationFrame(() => ink.classList.remove('still')));
  const left = on.offsetLeft - 24;
  if (strip.scrollLeft > left || strip.scrollLeft + strip.clientWidth < on.offsetLeft + on.offsetWidth + 24) strip.scrollTo({ left: Math.max(0, left), behavior: animate && !reduced ? 'smooth' : 'auto' });
}

function renderStrip() {
  const strip = $('[data-strip]');
  if (!strip) return;
  strip.innerHTML = `<span class="strip-ink" data-strip-ink aria-hidden="true"></span>${orderDays().map(dayTab).join('')}
    <button type="button" data-day="past" class="past" aria-pressed="${S.day === 'past' && !S.query}"><span class="d-rel">Earlier</span><span class="d-num past-num">30<small>days</small></span><span class="d-n">History</span></button>`;
  moveStripInk(false);
}

function ordersSummary() {
  const today = todayYMD();
  const up = S.orders.filter(o => o.pickup.date >= today && o.status !== 'cancelled' && o.status !== 'picked-up');
  const owed = up.filter(o => o.payment !== 'Paid online').reduce((s, o) => s + orderTotal(o), 0);
  if (!up.length) return 'Nothing waiting right now. New orders show up here the moment they come in.';
  return `${plural(up.length, 'order')} coming up.${owed ? ` ${money(owed)} to collect at pickup.` : ''}`;
}

function renderOrders() {
  if (!S.day || (S.day !== 'past' && S.day < todayYMD())) S.day = defaultDay();
  V('orders').innerHTML = `
  <div class="pg-head">
    <h1 class="pg-title">Orders</h1>
    <div class="pg-actions">
      <label class="search"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="M13 13l4 4"/></svg><span class="sr-only">Find an order</span><input type="search" data-osearch value="${esc(S.query)}" placeholder="Find an order" autocomplete="off"></label>
      ${REVIEW_TEXTS ? '<button type="button" class="btn text" data-rv-settings>Review texts</button>' : ''}
      <button type="button" class="btn text alert-btn${alerts.on() ? ' is-on' : ''}" data-alerts aria-pressed="${alerts.on()}">${alertLabel()}</button>
      <button type="button" class="btn soft" data-refresh-orders title="${S.checkedAt ? `Last checked ${clock(S.checkedAt)}` : ''}">Refresh</button>
    </div>
  </div>
  <p class="pg-lede" data-orders-lede>${esc(ordersSummary())}</p>
  <div data-rv-ready>${rvReadyHTML()}</div>
  <div class="strip" role="group" aria-label="Pickup day" data-strip></div>
  <div class="or-body" data-order-body>${orderBody()}</div>`;
  renderStrip();
}

function refreshOrderBody(kind = 'tickets') {
  if (S.view !== 'orders') { renderChrome(); return; }
  transition(() => {
    $('[data-order-body]').innerHTML = orderBody();
    const strip = $('[data-strip]');
    const scroll = strip ? strip.scrollLeft : 0;
    renderStrip();
    if (strip) strip.scrollLeft = scroll;
    const lede = $('[data-orders-lede]');
    if (lede) lede.textContent = ordersSummary();
    rvRefresh();
    renderChrome();
  }, kind);
}

V('orders').addEventListener('click', async e => {
  const al = e.target.closest('[data-alerts]');
  if (al) return toggleAlerts(al);
  if (e.target.closest('[data-rv-settings]')) return openReviewSheet();
  const send = e.target.closest('[data-rv-send]');
  if (send) { rvMark(send.dataset.rvSend, 'sent'); setTimeout(() => refreshOrderBody('fade'), 400); toast('Marked as sent.'); return; }
  const skip = e.target.closest('[data-rv-skip]');
  if (skip) { rvMark(skip.dataset.rvSkip, 'skipped'); refreshOrderBody('fade'); return; }
  const t = e.target.closest('[data-day]');
  if (t) {
    if (S.day === t.dataset.day && !S.query) return;
    const order = [...orderDays(), 'past'];
    const dir = order.indexOf(t.dataset.day) > order.indexOf(S.day) ? 'day-fwd' : 'day-back';
    S.day = t.dataset.day;
    if (S.query) { S.query = ''; $('[data-osearch]').value = ''; }
    $$('[data-day]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
    moveStripInk(true);
    transition(() => { $('[data-order-body]').innerHTML = orderBody(); }, dir);
    return;
  }
  if (e.target.closest('[data-refresh-orders]')) {
    const b = e.target.closest('[data-refresh-orders]');
    b.classList.add('spin');
    await loadOrders(true);
    b.classList.remove('spin');
    b.title = `Last checked ${clock(S.checkedAt)}`;
    refreshOrderBody('fade');
    toast(`Up to date as of ${clock(S.checkedAt)}.`);
  }
});

V('orders').addEventListener('input', e => {
  if (!e.target.matches('[data-osearch]')) return;
  S.query = e.target.value;
  $('[data-order-body]').innerHTML = orderBody();
  $$('[data-day]').forEach(b => b.setAttribute('aria-pressed', String(!S.query && b.dataset.day === S.day)));
  moveStripInk(true);
});

async function setStatus(id, status) {
  const o = S.orders.find(x => x.id === id);
  if (!o) return;
  const paidOnline = o.payment === 'Paid online';
  if (status === 'cancelled' && !(await ask({ title: `Cancel ${o.customer.name}'s order?`, text: paidOnline ? `Order ${o.id} was paid online. After cancelling here, refund it in your Square app or dashboard, and call or text them so they know.` : `Order ${o.id}. Remember to call or text them so they know.`, ok: 'Cancel order', cancel: 'Keep order', danger: true }))) return;
  const before = o.status;
  o.status = status;
  refreshOrderBody();
  try {
    const res = await api('/api/orders', { id, status });
    if (res && res.squareNote) setTimeout(() => toast(res.squareNote, true), 2600);
    if (status === 'picked-up') rvSchedule(o); else if (before === 'picked-up') rvUnschedule(id);
    if (status === 'picked-up' || before === 'picked-up') refreshOrderBody('fade');
    toast(status === 'picked-up' ? `${o.customer.name} picked up. All done.` : status === 'cancelled' ? `${o.customer.name}'s order is cancelled.` : 'Moved back.');
  } catch (err) {
    o.status = before;
    refreshOrderBody();
    toast(err.message, true);
  }
}

async function deleteOrder(id) {
  const o = S.orders.find(x => x.id === id);
  if (!o) return;
  if (!(await ask({ title: 'Delete this order for good?', text: `${o.customer.name}, ${o.id}. It cannot be brought back.`, ok: 'Delete order', cancel: 'Keep it', danger: true }))) return;
  try {
    await api('/api/orders', { id, action: 'delete' });
    S.realOrders = S.realOrders.filter(x => x.id !== id);
    withPractice();
    refreshOrderBody();
    toast('Order deleted.');
  } catch (err) { toast(err.message, true); }
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-status]');
  if (b) return setStatus(b.dataset.id, b.dataset.status);
  const d = e.target.closest('[data-delete-order]');
  if (d) return deleteOrder(d.dataset.deleteOrder);
});

/* ---------- Menu ---------- */
const photoOrMark = (photo, name) => photo
  ? `<img src="${esc(photo.src)}" alt="" loading="lazy">`
  : `<span class="mark">${esc((name || '?').trim().charAt(0))}</span>`;

function itemRow(it, gi, ii) {
  const sv = serveOptions(it);
  const tags = [sv.length > 1 ? 'Hot or frozen' : sv[0] ? SERVE[sv[0]] + ' only' : '', prepDays(it) > 1 ? `${prepDays(it)} days notice` : prepDays(it) === 0 ? 'Same day' : '', it.window ? `Pickup ${fmtRange(it.window.from, it.window.to)}` : '',].filter(Boolean);
  const detail = [it.flavors ? `${it.flavors.length} ${it.id === 'empanadas' ? 'fillings' : 'flavors'}` : (it.desc || ''), ...tags].filter(Boolean).join(' \u00b7 ');
  return `<li class="mn-item${it.hidden ? ' off' : ''}" data-ii="${ii}">
    <button type="button" class="mn-open" data-item-edit><span class="sr-only">Edit </span>
      <span class="mn-ph">${photoOrMark(it.photo, it.name)}</span>
      <span class="mn-txt"><strong>${esc(it.name)}${it.sub ? ` <i>${esc(it.sub)}</i>` : ''}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</span>
      <span class="mn-price">${esc(priceText({ sizes: it.sizes.map(z => ({ ...z, price: Number(z.price) || 0 })) }))}</span>
    </button>
    ${it.id ? `<button type="button" class="mn-stock${maxPerDay(it) || it.stock ? ' set' : ''}" data-stock-open><span class="sr-only">Daily stock for ${esc(it.name)}: </span><b>${maxPerDay(it) || (it.stock ? 'Set' : 'No')}</b><small>${maxPerDay(it) ? 'a day' : it.stock ? 'by day' : 'limit'}</small></button>` : ''}
    <label class="mn-avail">${sw(!it.hidden, `data-soldout="${gi}.${ii}"`, `${it.name} available today`)}<em>${it.hidden ? 'Sold out' : 'Available'}</em></label>
  </li>`;
}

function renderMenu() {
  const c = S.content;
  V('menu').innerHTML = `
  <div class="pg-head">
    <h1 class="pg-title">Menu</h1>
    <div class="pg-actions"><button type="button" class="btn text" data-menu-csv>Download menu</button><button type="button" class="btn soft" data-add-section>New section</button></div>
  </div>
  <p class="pg-lede">Tap any item to change it. Flip the switch when something sells out.</p>
  <div class="pg-cols">
    <nav class="pg-index" aria-label="Menu sections">${c.menu.map((g, gi) => `<a href="#sec-${gi}"${gi === 0 ? ' class="on"' : ''}>${esc(g.group || 'Untitled')}<span>${g.items.length}</span></a>`).join('')}</nav>
    <div class="pg-body">
      ${c.menu.map((g, gi) => `<section class="mn-sec" id="sec-${gi}" data-gi="${gi}">
        <button type="button" class="mn-sec-head" data-sec-edit>
          <span><h2>${esc(g.group || 'Untitled')}</h2>${g.blurb ? `<p>${esc(g.blurb)}</p>` : ''}</span>
          <span class="hint">Edit section</span>
        </button>
        <ul class="mn-list">${g.items.map((it, ii) => itemRow(it, gi, ii)).join('')}</ul>
        <button type="button" class="add-line" data-add-item><span aria-hidden="true">+</span>Add an item to ${esc(g.group || 'this section')}</button>
      </section>`).join('')}
      <section class="square" aria-labelledby="sq-title" data-sq-panel>${sqPanelInner()}</section>
    </div>
  </div>`;
  watchIndex(V('menu'));
  if (!S.sqLoaded) { S.sqLoaded = true; loadSquare(); }
}

/* ---------- Square item list: the dashboard is the master for names and prices ---------- */
async function loadSquare() {
  try { S.sq = await api('/api/square-sync'); } catch (err) { S.sq = { error: err.message }; }
  if (S.sq && S.sq.pulled && S.sq.pulled.length) await tookFromSquare(S.sq.pulled);
  paintSquare();
}
// Something was changed in Square: it is already on the live menu, so reload the menu and say what changed.
async function tookFromSquare(pulled) {
  try {
    const [draftC, liveC] = await Promise.all([api('/api/content?draft=1'), fetch('/api/content', { cache: 'no-store' }).then(r => r.json())]);
    const keepEdits = changedAreas().includes('menu');
    S.live = upgradeContent(liveC);
    if (!keepEdits) S.content = upgradeContent(draftC.content || draftC);
    S.status = draftC.status || S.status;
    if (S.view === 'menu') renderMenu(); else renderChrome();
  } catch {}
  toast(`From Square: ${pulled.join('; ')}.`);
}
function paintSquare() { const el = $('[data-sq-panel]'); if (el) el.innerHTML = sqPanelInner(); }
function sqPanelInner() {
  const q = S.sq;
  if (!q) return `<div><h2 id="sq-title">Square</h2><p>Checking Square\u2026</p></div>`;
  if (q.error) return `<div><h2 id="sq-title">Square</h2><p>${esc(q.error)}</p></div><button type="button" class="btn soft" data-sq-check>Try again</button>`;
  if (!q.connected) return `<div><h2 id="sq-title">Square <span class="soon">not connected yet</span></h2>
    <p>Once it is, this menu and your Square item list stay matched both ways.</p></div>`;
  const fromSquare = q.changes.filter(c => c.source === 'square');
  const fromHere = q.changes.filter(c => c.source === 'dashboard');
  const when = q.pushedAt ? new Date(q.pushedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const label = c => `${esc(c.name)}${c.size ? `, ${esc(c.size.toLowerCase())}` : ''}`;
  return `<div class="sq-main">
      <h2 id="sq-title">Square${q.env === 'sandbox' ? ' <span class="soon">test account</span>' : ''}</h2>
      <p>${q.linked ? `${q.linked} items linked${when ? `, last sent ${esc(when)}` : ''}. ` : 'Nothing sent to Square yet. '}Items, names, descriptions, photos, sections, sizes, prices and sold out stay matched both ways. Publish here and Square follows; change something in Square and it shows up here within a minute. Fillings, hot or frozen, notice, pickup hours and stock limits stay here only.</p>
      ${fromSquare.length ? `<div class="sq-changes"><h3>Changed in Square</h3><ul>${fromSquare.map(c => `<li><span>${label(c)}</span><span class="sq-was">${money(c.site)} here</span><button type="button" class="btn soft sm" data-sq-take="${esc(c.itemId)}|${esc(c.sizeId)}|${c.square}">Use ${money(c.square)}</button></li>`).join('')}</ul>
        ${fromSquare.length > 1 ? '<button type="button" class="btn text sm" data-sq-take-all>Use all Square prices</button>' : ''}
        <p class="sq-note">Taking a price puts it in your draft. Publish to put it on the website.</p></div>` : ''}
      ${fromHere.length ? `<p class="sq-note">${fromHere.length === 1 ? '1 item differs' : `${fromHere.length} items differ`} from Square. Send to Square to match them.</p>` : ''}
    </div>
    <div class="sq-acts"><button type="button" class="btn text" data-sq-check>Check Square</button><button type="button" class="btn soft" data-sq-push>Send to Square</button></div>`;
}
function takeSquarePrice(itemId, sizeId, price) {
  const it = allItemsOf(S.content).find(x => x.id === itemId);
  const z = it && it.sizes.find(x => x.id === sizeId);
  if (!z) return false;
  z.price = Number(price);
  S.sq.changes = S.sq.changes.filter(c => !(c.itemId === itemId && c.sizeId === sizeId));
  return true;
}
document.addEventListener('click', async e => {
  if (e.target.closest('[data-sq-check]')) { S.sq = null; paintSquare(); return loadSquare(); }
  const take = e.target.closest('[data-sq-take]');
  if (take) {
    const [itemId, sizeId, price] = take.dataset.sqTake.split('|');
    if (takeSquarePrice(itemId, sizeId, price)) { queue('content'); renderMenu(); toast('Taken into your draft. Publish to put it on the website.'); }
    return;
  }
  if (e.target.closest('[data-sq-take-all]')) {
    S.sq.changes.filter(c => c.source === 'square').forEach(c => takeSquarePrice(c.itemId, c.sizeId, c.square));
    queue('content'); renderMenu(); toast('Square prices taken into your draft. Publish to put them on the website.');
    return;
  }
  const push = e.target.closest('[data-sq-push]');
  if (push) {
    if (changedAreas().includes('menu') && !(await ask({ title: 'Send to Square?', text: 'Square gets the prices that are live on the website now. Your unpublished menu edits go to Square when you publish them.', ok: 'Send to Square', cancel: 'Not now' }))) return;
    push.disabled = true; push.textContent = 'Sending\u2026';
    try { S.sq = await api('/api/square-sync', { op: 'push' }); toast(S.sq.imagesLeft ? `Sent. ${S.sq.imagesLeft} photos still to go: tap Send to Square again.` : 'Square now matches the website menu.'); }
    catch (err) { toast(err.message, true); }
    paintSquare();
  }
});

async function setSoldOut(gi, ii, onMenu, input) {
  const it = S.content.menu[gi].items[ii];
  const hidden = !onMenu;
  if (hidden && !(await checkSoldOut(it))) { input.checked = true; return; }
  const row = input.closest('.mn-item');
  const apply = h => {
    if (h) it.hidden = true; else delete it.hidden;
    const liveItem = liveTwin(it.id);
    if (liveItem) { if (h) liveItem.hidden = true; else delete liveItem.hidden; }
    if (row) { row.classList.toggle('off', h); $('em', row).textContent = h ? 'Sold out' : 'Available'; }
    input.checked = !h;
  };
  apply(hidden);
  try {
    const r = await api('/api/content', { op: 'soldout', id: it.id, hidden });
    S.status = r.status;
    renderChrome();
    if (r.squareNote) toast(r.squareNote, true);
    else toast(hidden ? `${it.name} shows as sold out.` : `${it.name} is available again.`);
  } catch (err) {
    if (/not on the menu/i.test(err.message)) { queue('content'); return; }
    apply(!hidden);
    toast(err.message, true);
  }
}

/* A plain spreadsheet of the menu, one row per size, for DoorDash or anywhere else that asks for one. */
function menuCSV() {
  const cell = v => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const abs = src => (src ? new URL(src, SITE_ORIGIN).href : '');
  const rows = [['Category', 'Item', 'Description', 'Size', 'Price', 'Choices', 'Hot or frozen', 'Days notice', 'Available', 'Photo']];
  for (const g of S.content.menu) for (const it of g.items) for (const z of it.sizes) {
    const sv = serveOptions(it);
    rows.push([g.group, it.name, [it.sub, it.desc].filter(Boolean).join('. '), it.sizes.length > 1 ? z.label : '', Number(z.price).toFixed(2),
      (it.flavors || []).map(f => f.name).join('; '), sv.map(x => SERVE[x]).join(' or '), prepDays(it), it.hidden ? 'No' : 'Yes', abs(it.photo && it.photo.src)]);
  }
  return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}

V('menu').addEventListener('click', e => {
  if (!e.target.closest('[data-menu-csv]')) return;
  const url = URL.createObjectURL(new Blob([menuCSV()], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `grandma-veras-menu-${todayYMD()}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('Menu downloaded. It opens in Excel or Google Sheets.');
});

V('menu').addEventListener('change', e => {
  const q = e.target.closest('[data-soldout]');
  if (!q) return;
  const [gi, ii] = q.dataset.soldout.split('.').map(Number);
  setSoldOut(gi, ii, q.checked, q);
});

V('menu').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const sec = b.closest('[data-gi]');
  const gi = sec ? Number(sec.dataset.gi) : -1;
  if (b.matches('[data-item-edit]')) return openItemSheet(gi, Number(b.closest('[data-ii]').dataset.ii));
  if (b.matches('[data-stock-open]')) return openStockSheet(gi, Number(b.closest('[data-ii]').dataset.ii));
  if (b.matches('[data-add-item]')) return openItemSheet(gi, -1);
  if (b.matches('[data-sec-edit]')) return openSectionSheet(gi);
  if (b.matches('[data-add-section]')) return openSectionSheet(-1);
});

/* Item sheet */
const priceRow = (z = { label: '', price: '' }) => `<div class="pr-row">
  <input class="fld" type="text" name="label" value="${esc(z.label)}" placeholder="Each" aria-label="Size">
  <span class="pr-dollar">$</span><input class="fld" type="number" name="price" value="${esc(z.price)}" min="0" step="0.25" inputmode="decimal" aria-label="Price">
  <button type="button" class="icon-btn sm" data-del-price aria-label="Remove this size"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg></button>
</div>`;

function sheetPhotoHTML() {
  const p = sheet.item.photo;
  return `<div class="sp-img${p ? '' : ' empty'}">${p ? `<img src="${esc(p.src)}" alt="">` : '<span>No photo yet</span>'}</div>
    <div class="sp-tools">
      <label class="btn soft sm file">${p ? 'Replace photo' : 'Add a photo'}${fileInput('data-sheet-file')}</label>
      ${p ? '<button type="button" class="btn text sm danger-text" data-sheet-photo-del>Remove</button>' : ''}
    </div>`;
}

const serveValue = it => { const v = serveOptions(it); return v.length > 1 ? 'both' : v[0] || ''; };

function openItemSheet(gi, ii) {
  const isNew = ii < 0;
  if (!isNew) { stk = { gi, ii, month: monthStart(todayYMD()), day: '' }; lpGo('/', `[data-dish="${S.content.menu[gi].items[ii].id}"]`, { flash: true }); }
  const g = S.content.menu[gi];
  const it = isNew ? { name: '', sub: '', desc: '', sizes: [{ label: 'Each', price: '' }] } : clone(g.items[ii]);
  openSheet({ type: 'item', gi, ii, item: it }, `<form class="sh-form" data-item-form novalidate>
    ${sheetHead(g.group, isNew ? 'New item' : it.name)}
    <div class="sh-body">
      <div class="sp" data-sheet-photo></div>
      <div class="f"><label class="lbl" for="i-name">Name</label><input class="fld serif" id="i-name" name="name" value="${esc(it.name)}" required></div>
      <div class="f"><label class="lbl" for="i-sub">Small note in italics <span>optional</span></label><input class="fld serif" id="i-sub" name="sub" value="${esc(it.sub || '')}" placeholder="Like Moqueca"></div>
      <div class="f"><label class="lbl" for="i-desc">Description <span>optional</span></label><textarea class="fld serif" id="i-desc" name="desc" rows="2" data-grow>${esc(it.desc || '')}</textarea></div>
      <div class="f"><span class="lbl">Price</span><p class="hint">One price, or one for each size.</p>
        <div data-prices>${it.sizes.map(priceRow).join('')}</div>
        <button type="button" class="add-line sm" data-add-price><span aria-hidden="true">+</span>Add a size</button>
      </div>
      <div class="f"><label class="lbl" for="i-flavors">Fillings or flavors <span>one per line, optional</span></label><textarea class="fld serif" id="i-flavors" name="flavors" rows="3" data-grow>${esc((it.flavors || []).map(f => f.name).join('\n'))}</textarea></div>
      <div class="f grid2 opts">
        <label><span class="lbl">Order ahead</span><span class="sub">How early to order</span><select class="fld" name="prepDays">${[0, 1, 2, 3, 4, 5, 6, 7].map(n => `<option value="${n}"${prepDays(it) === n ? ' selected' : ''}>${n === 0 ? 'Same day' : n === 1 ? '1 day (the day before)' : `${n} days`}</option>`).join('')}</select></label>
        <label><span class="lbl">Hot or frozen</span><span class="sub">Or let customers choose</span><select class="fld" name="serve">${[['', 'Not needed'], ['hot', 'Hot only'], ['frozen', 'Frozen only'], ['both', 'Customer picks']].map(([v, t]) => `<option value="${v}"${serveValue(it) === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>
      ${isNew ? '' : `<section class="item-stock"><h3>Stock and pickup hours</h3><p class="hint">${S.status.practice ? 'These save by themselves.' : 'These save live right away, no need to press Save.'}</p><div data-stock-sec>${stockBody(S.content.menu[gi].items[ii])}</div></section>`}
      ${isNew ? '' : `<div class="f"><span class="lbl">Place on the menu</span>
        <div class="row-btns"><button type="button" class="btn soft sm" data-item-move="-1" ${ii === 0 ? 'disabled' : ''}>Move up</button><button type="button" class="btn soft sm" data-item-move="1" ${ii === g.items.length - 1 ? 'disabled' : ''}>Move down</button></div></div>`}
      <p class="ow-err" data-sheet-err></p>
    </div>
    <footer class="sh-foot">
      ${isNew ? '<span></span>' : '<button type="button" class="btn text danger-text" data-del-item>Remove item</button>'}
      <span class="row-btns"><button type="button" class="btn text" data-close-sheet>Cancel</button><button type="submit" class="btn primary">${isNew ? 'Add to menu' : 'Save'}</button></span>
    </footer>
  </form>`);
  $('[data-sheet-photo]').innerHTML = sheetPhotoHTML();
}

function openSectionSheet(gi) {
  const isNew = gi < 0;
  const g = isNew ? { group: '', blurb: '', items: [] } : S.content.menu[gi];
  openSheet({ type: 'section', gi }, `<form class="sh-form" data-section-form novalidate>
    ${sheetHead('Menu section', isNew ? 'New section' : g.group)}
    <div class="sh-body">
      <div class="f"><label class="lbl" for="s-name">Section name</label><input class="fld serif" id="s-name" name="group" value="${esc(g.group)}" placeholder="Like Breads" required></div>
      <div class="f"><label class="lbl" for="s-note">Note under the name <span>optional</span></label><input class="fld serif" id="s-note" name="blurb" value="${esc(g.blurb || '')}" placeholder="Like Baked in our Rockville kitchen."></div>
      ${isNew ? '' : `<div class="f"><span class="lbl">Place on the menu</span>
        <div class="row-btns"><button type="button" class="btn soft sm" data-sec-move="-1" ${gi === 0 ? 'disabled' : ''}>Move up</button><button type="button" class="btn soft sm" data-sec-move="1" ${gi === S.content.menu.length - 1 ? 'disabled' : ''}>Move down</button></div></div>`}
      <p class="ow-err" data-sheet-err></p>
    </div>
    <footer class="sh-foot">
      ${isNew ? '<span></span>' : '<button type="button" class="btn text danger-text" data-del-sec>Remove section</button>'}
      <span class="row-btns"><button type="button" class="btn text" data-close-sheet>Cancel</button><button type="submit" class="btn primary">${isNew ? 'Add section' : 'Save'}</button></span>
    </footer>
  </form>`);
}

/* ---------- Daily stock calendar ---------- */
// One item's stock: an every-day number, and any single day changed on a month calendar. Saves live right away.
const WEEK_HEAD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
let stk = null;

function pickupOpen(d) {
  const h = S.liveHours;
  const k = h.kitchen.days[dayKey(d)];
  return Boolean((k && k.open) || h.markets.some(m => m.day === dayKey(d)));
}
function bookedFor(id, d) {
  let n = 0;
  for (const o of S.orders) if (o.pickup.date === d && o.status !== 'cancelled') for (const i of o.items || []) if (String(i.key || '').split('.')[0] === id) n += i.qty;
  return n;
}
const monthStart = ymd => `${ymd.slice(0, 7)}-01`;
function addMonths(first, n) {
  let [y, m] = first.split('-').map(Number);
  m += n; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12 + 12) % 12 + 1;
  return `${y}-${String(m).padStart(2, '0')}-01`;
}

function stockCal() {
  const it = S.content.menu[stk.gi].items[stk.ii];
  const today = todayYMD();
  const first = stk.month;
  // In this month, start at the current week so past weeks don't take up room.
  let start = first;
  if (first === monthStart(today)) { start = addDays(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7)); if (start < first) start = first; }
  const lead = (new Date(`${start}T12:00:00Z`).getUTCDay() + 6) % 7;
  const days = [];
  for (let d = start; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) days.push(d);
  const minM = monthStart(today), maxM = addMonths(minM, 3);
  const cells = days.map(d => {
    const past = d < today;
    const open = pickupOpen(d);
    const own = it.stock && it.stock[d] !== undefined;
    const cap = stockFor(it, d);
    const used = bookedFor(it.id, d);
    const ownT = it.windows && it.windows[d];
    const win = itemWindow(it, d);
    const cls = ['sc', past && 'past', !open && 'shut', own && 'own', ownT && 'own-t', cap === 0 && 'zero', cap !== null && used >= cap && cap > 0 && 'full', stk.day === d && 'pick'].filter(Boolean).join(' ');
    const big = cap === null ? '' : String(cap);
    return `<button type="button" class="${cls}" data-sc="${d}"${past ? ' disabled' : ''}>
      <span class="sr-only">${esc(prettyDate(d, { weekday: 'long', month: 'long' }))} </span><span class="sc-d">${Number(d.slice(8))}</span>
      ${!past && open ? `<span class="sr-only">, you can sell ${cap === null ? 'any number' : ''}</span><span class="sc-n">${big}</span><span class="sc-u">${used ? `${used} ordered` : cap === 0 ? 'None' : ''}</span>${win ? `<span class="sc-t">${shortT(win[0])} to ${shortT(win[1])}</span>` : ''}` : !past ? '<span class="sc-u">No pickup</span>' : ''}
    </button>`;
  }).join('');
  return `<div class="sc-top">
      <button type="button" class="icon-btn" data-sc-month="-1" aria-label="Previous month"${first <= minM ? ' disabled' : ''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 4l-6 6 6 6"/></svg></button>
      <h3>${esc(prettyDate(first, { month: 'long', year: 'numeric' }))}</h3>
      <button type="button" class="icon-btn" data-sc-month="1" aria-label="Next month"${first >= maxM ? ' disabled' : ''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4l6 6-6 6"/></svg></button>
    </div>
    <div class="sc-grid">${WEEK_HEAD.map(w => `<span class="sc-h">${w}</span>`).join('')}${'<span></span>'.repeat(lead)}${cells}</div>
    <div class="sc-edit" data-sc-edit>${stk.day ? dayEditor(it, stk.day) : '<p class="hint">Tap a day to give it its own number, like more for a busy Saturday or none on a day off.</p>'}</div>`;
}

const shortT = t => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}`; };
const timePair = (attr, w) => `<span class="sc-times"><input class="fld" type="time" data-${attr}-from value="${w ? w[0] : ''}" aria-label="From"><span>to</span><input class="fld" type="time" data-${attr}-to value="${w ? w[1] : ''}" aria-label="To"></span>`;

function dayEditor(it, d) {
  const own = it.stock && it.stock[d] !== undefined;
  const used = bookedFor(it.id, d);
  return `<div class="sc-day">
    <p class="sc-day-t"><strong>${esc(prettyDate(d, { weekday: 'long', month: 'long', day: 'numeric' }))}</strong><small>${used ? `${used} already ordered. ` : ''}${own ? 'Has its own number.' : maxPerDay(it) ? `Uses the every-day number, ${maxPerDay(it)}.` : 'No limit set.'}</small></p>
    <div class="sc-day-row">
      <span class="stepper"><button type="button" data-sc-step="-1" aria-label="One less">\u2212</button><input class="fld" type="number" min="0" max="999" inputmode="numeric" data-sc-val value="${own ? it.stock[d] : (maxPerDay(it) || '')}" placeholder="No limit" aria-label="Stock for this day"><button type="button" data-sc-step="1" aria-label="One more">+</button></span>
      <button type="button" class="btn primary sm" data-sc-save>Save day</button>
    </div>
    <div class="row-btns">
      <button type="button" class="btn soft sm" data-sc-none>None this day</button>
      ${own ? '<button type="button" class="btn text sm" data-sc-clear>Use every-day number</button>' : ''}
    </div>
    <p class="sc-sub"><strong>Pickup hours this day</strong><small>${it.windows && it.windows[d] ? 'Has its own hours.' : it.window ? `Uses the every-day hours, ${fmtRange(it.window.from, it.window.to)}.` : 'All opening hours.'}</small></p>
    <div class="sc-day-row">${timePair('dt', itemWindow(it, d))}<button type="button" class="btn primary sm" data-dt-save>Save hours</button></div>
    ${it.windows && it.windows[d] ? '<div class="row-btns"><button type="button" class="btn text sm" data-dt-clear>Use every-day hours</button></div>' : ''}
  </div>`;
}

// The every-day stock and hours, then the month calendar. Used in the stock sheet and inside the item editor.
function stockBody(it) {
  const many = it.sizes.length > 1;
  return `<div class="f sc-onhand">
      <span class="lbl">In stock right now</span>
      <span class="sub">For same-day pickup. Square shows the same count, and sales in the shop lower it here too. Empty means not counted.</span>
      ${it.sizes.map(z => `<div class="sc-day-row">${many ? `<label class="oh-lbl" for="oh-${esc(z.id)}">${esc(z.label)}</label>` : ''}<input class="fld" id="oh-${esc(z.id)}" type="number" min="0" max="9999" inputmode="numeric" data-oh="${esc(z.id)}" value="${z.onHand ?? ''}" placeholder="Not counted"${many ? '' : ' aria-label="In stock right now"'}><button type="button" class="btn soft sm" data-oh-save="${esc(z.id)}">Save</button></div>`).join('')}
    </div>
    <div class="sc-defaults">
      <div class="f sc-every">
        <label class="lbl" for="sc-def">Stock every day</label>
        <span class="sub">Empty means no limit</span>
        <div class="sc-day-row"><input class="fld" id="sc-def" type="number" min="0" max="999" inputmode="numeric" data-sc-def value="${maxPerDay(it) || ''}" placeholder="No limit"><button type="button" class="btn soft sm" data-sc-def-save>Save</button></div>
      </div>
      <div class="f sc-every">
        <span class="lbl">Pickup hours every day</span>
        <span class="sub">${it.window ? '<button type="button" class="link" data-wt-clear>Use all opening hours</button>' : 'Empty means all opening hours'}</span>
        <div class="sc-day-row">${timePair('wt', it.window ? [it.window.from, it.window.to] : null)}<button type="button" class="btn soft sm" data-wt-save>Save</button></div>
      </div>
    </div>
    <div class="sc-cal" data-sc-cal>${stockCal()}</div>
    <p class="sc-key"><span class="k own"></span>Own number<span class="k ownt"></span>Own hours<span class="k full"></span>Sold out<span class="k zero"></span>None</p>`;
}
function drawStockSec() {
  const sec = $('[data-stock-sec]');
  if (sec && stk) sec.innerHTML = stockBody(S.content.menu[stk.gi].items[stk.ii]);
}

function openStockSheet(gi, ii, keep) {
  const it = S.content.menu[gi].items[ii];
  const scroll = keep && $('.sh-body') ? $('.sh-body').scrollTop : 0;
  stk = keep ? { ...keep } : { gi, ii, month: monthStart(todayYMD()), day: '' };
  openSheet({ type: 'stock', gi, ii }, `<div class="sh-form stock-sheet">
    ${sheetHead(it.name, 'Stock and pickup hours')}
    <div class="sh-body">
      <div data-stock-sec>${stockBody(it)}</div>
    </div>
    <footer class="sh-foot"><span class="hint">${S.status.practice ? 'Changes save by themselves.' : 'Changes go live right away.'}</span><button type="button" class="btn primary" data-close-sheet>Done</button></footer>
  </div>`);
  if (scroll) $('.sh-body').scrollTop = scroll;
}

function drawStock() { const c = $('[data-sc-cal]'); if (c) c.innerHTML = stockCal(); }

/* ---------- A check before stock changes ---------- */
// Shows now, after, and the orders already in, before anything is saved. Orders already in are never changed or cancelled.
const comingOrders = id => S.orders.filter(o => o.pickup.date >= todayYMD() && waiting(o) && (o.items || []).some(i => String(i.key || '').split('.')[0] === id));
const dayName = d => prettyDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
const amount = v => (v === null || v === undefined ? 'No limit' : v === 0 ? 'None' : String(v));
function checkChange({ title, rows, say, orders = [], id = '', ok = 'Save', danger = false }) {
  const list = orders.slice(0, 5).map(o => `<li><b>${esc(o.customer.name)}</b><span>${esc(dayName(o.pickup.date))}${o.pickup.timeLabel ? `, ${esc(o.pickup.timeLabel)}` : ''}</span><span>${(o.items || []).filter(i => String(i.key || '').split('.')[0] === id).reduce((n, i) => n + i.qty, 0)}</span></li>`).join('');
  const more = `<dl class="chk">${rows.map(([what, now, after]) => `<div><dt>${esc(what)}</dt><dd>${now === after ? `<b>${esc(now)}</b>` : `<span class="sr-only">Now </span>${esc(now)}<i aria-hidden="true">\u2192</i><span class="sr-only">After </span><b>${esc(after)}</b>`}</dd></div>`).join('')}</dl>
    ${orders.length ? `<div class="chk-stop"><p><b>${plural(orders.length, 'order')} already ${orders.length === 1 ? 'has' : 'have'} this.</b> You still need to make ${orders.length === 1 ? 'it' : 'them'}. Nothing is cancelled.</p><ul>${list}${orders.length > 5 ? `<li><span>and ${orders.length - 5} more</span></li>` : ''}</ul></div>` : ''}`;
  return ask({ title, more, text: `${say}${S.status.practice ? ' You are in practice mode, so the website does not change.' : ''}`, ok, cancel: 'Go back', danger });
}
function checkStock(it, date, value) {
  const now = date ? stockFor(it, date) : maxPerDay(it) || null;
  const usual = maxPerDay(it) || null;
  const after = date ? (value === null ? usual : value) : value || null;
  if (now === after && !(date && value === null)) { toast('Nothing changed.'); return false; }
  if (date) {
    const had = bookedFor(it.id, date);
    const short = after !== null && after < had;
    const left = after === null ? null : Math.max(0, after - had);
    return checkChange({
      title: `${it.name}, ${dayName(date)}`, id: it.id, rows: [['How many you can sell', amount(now), amount(after)], ...(had ? [['Already ordered', String(had), String(had)]] : [])],
      say: after === null ? 'Customers can order as many as they like for this day.' : left ? `Customers can still order ${left} for this day.` : 'Customers see it as sold out for this day.',
      orders: short ? comingOrders(it.id).filter(o => o.pickup.date === date) : [], ok: left === 0 ? 'Stop selling it' : 'Save', danger: left === 0
    });
  }
  // The every-day number: days with their own number keep it.
  const own = Object.keys(it.stock || {}).filter(d => d >= todayYMD());
  const full = after === null ? [] : [...new Set(comingOrders(it.id).map(o => o.pickup.date))].filter(d => !own.includes(d) && bookedFor(it.id, d) > after);
  return checkChange({
    title: `${it.name}, every day`, id: it.id, rows: [['How many you can sell a day', amount(now), amount(after)]],
    say: `${after === null ? 'Customers can order as many as they like.' : `After ${after} for one day, customers see it as sold out for that day.`}${own.length ? ` ${plural(own.length, 'day')} you set by hand ${own.length === 1 ? 'keeps its' : 'keep their'} own number.` : ''}`,
    orders: comingOrders(it.id).filter(o => full.includes(o.pickup.date))
  });
}
function checkTimes(it, date, win) {
  const say = w => (w ? fmtRange(w[0], w[1]) : 'All opening hours');
  const now = itemWindow(date ? it : { window: it.window }, date);
  const after = win ? [win.from, win.to] : date && it.window ? [it.window.from, it.window.to] : null;
  if (say(now) === say(after)) { if (date && it.windows && it.windows[date]) return true; toast('Nothing changed.'); return false; }
  const out = after ? comingOrders(it.id).filter(o => (date ? o.pickup.date === date : !(it.windows && it.windows[o.pickup.date])) && o.pickup.time && (o.pickup.time < after[0] || o.pickup.time >= after[1])) : [];
  return checkChange({
    title: `${it.name}, ${date ? dayName(date) : 'every day'}`, id: it.id, rows: [['Pickup hours', say(now), say(after)]],
    say: after ? 'Customers who order this can only pick up in these hours.' : 'Customers can pick this up any time you are open.', orders: out
  });
}
const checkSoldOut = it => checkChange({
  title: `Mark ${it.name} sold out?`, id: it.id, rows: [['On the menu', 'Available', 'Sold out']],
  say: 'Nobody can order it, for any day, until you switch it back on.', orders: comingOrders(it.id), ok: 'Mark it sold out', danger: true
});

async function saveStock(date, value) {
  const it = S.content.menu[stk.gi].items[stk.ii];
  if (!(await checkStock(it, date, value))) return;
  const apply = (target, v) => {
    if (!target) return;
    if (date) {
      target.stock = { ...(target.stock || {}) };
      if (v === null) delete target.stock[date]; else target.stock[date] = v;
      if (!Object.keys(target.stock).length) delete target.stock;
    } else if (v) target.maxPerDay = v; else delete target.maxPerDay;
  };
  const before = clone(it);
  apply(it, value);
  apply(liveTwin(it.id), value);
  drawStock();
  try {
    const r = await api('/api/content', { op: 'stock', id: it.id, date, value });
    S.status = r.status;
    renderChrome();
    toast(date ? `${prettyDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}: ${value === null ? 'back to the every-day number' : value === 0 ? 'none' : `${value} ${it.name}`}.` : value ? `${it.name}: ${value} a day.` : `${it.name}: no daily limit.`);
  } catch (err) {
    Object.keys(it).forEach(k => delete it[k]); Object.assign(it, before);
    drawStock();
    toast(err.message, true);
  }
}

// In stock right now for one size. Goes live, and to Square, right away.
async function saveOnHand(sizeId, value) {
  const it = S.content.menu[stk.gi].items[stk.ii];
  const z0 = it.sizes.find(x => x.id === sizeId);
  const today = comingOrders(it.id).filter(o => o.pickup.date === todayYMD());
  const count = v => (v === null || v === undefined ? 'Not counted' : String(v));
  if (count(z0.onHand) === count(value)) { toast('Nothing changed.'); return; }
  if (!(await checkChange({
    title: `${it.sizes.length > 1 ? `${z0.label} ${it.name}` : it.name}, in stock right now`, id: it.id, rows: [['In stock right now', count(z0.onHand), count(value)]],
    say: value === null ? 'Same-day orders have no stock limit.' : value === 0 ? 'Nobody can order it for today.' : `Customers can order up to ${value} for today.`,
    orders: value === 0 ? today : [], ok: 'Save', danger: value === 0
  }))) return;
  const apply = target => {
    const z = target && target.sizes.find(x => x.id === sizeId);
    if (!z) return;
    if (value === null) delete z.onHand; else { z.onHand = value; if (value > 0) delete target.hidden; }
  };
  const before = clone(it);
  apply(it); apply(liveTwin(it.id));
  try {
    const r = await api('/api/content', { op: 'onhand', id: it.id, sizeId, value });
    S.status = r.status;
    renderChrome();
    const z = it.sizes.find(x => x.id === sizeId);
    const name = it.sizes.length > 1 ? `${z.label} ${it.name}` : it.name;
    if (r.squareNote) toast(r.squareNote, true);
    else toast(value === null ? `${name}: not counted.` : `${name}: ${value} in stock.`);
  } catch (err) {
    Object.keys(it).forEach(k => delete it[k]); Object.assign(it, before);
    toast(err.message, true);
  }
  drawStockSec();
}

async function saveTimes(date, win) {
  const it = S.content.menu[stk.gi].items[stk.ii];
  if (!(await checkTimes(it, date, win))) return;
  const apply = target => {
    if (!target) return;
    if (date) {
      target.windows = { ...(target.windows || {}) };
      if (win) target.windows[date] = win; else delete target.windows[date];
      if (!Object.keys(target.windows).length) delete target.windows;
    } else if (win) target.window = win; else delete target.window;
  };
  const before = clone(it);
  apply(it); apply(liveTwin(it.id));
  if (date) drawStock(); else drawStockSec();
  try {
    const r = await api('/api/content', { op: 'times', id: it.id, date, ...(win || {}) });
    S.status = r.status;
    renderChrome();
    const when = date ? prettyDate(date, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Every day';
    toast(`${when}: ${win ? `pickup ${fmtRange(win.from, win.to)}` : date ? 'back to the every-day hours' : 'all opening hours'}.`);
  } catch (err) {
    Object.keys(it).forEach(k => delete it[k]); Object.assign(it, before);
    drawStock();
    toast(err.message, true);
  }
}
function readPair(attr) {
  const from = $(`[data-${attr}-from]`).value; const to = $(`[data-${attr}-to]`).value;
  if (!from && !to) return { win: null };
  if (!from || !to || from >= to) return { err: 'The end time needs to be after the start time.' };
  return { win: { from, to } };
}

$('[data-sheet]').addEventListener('click', e => {
  if (!sheet) return;
  if (sheet.type === 'item' && e.target.closest('[data-stock-from-item]')) { const { gi, ii } = sheet; return openStockSheet(gi, ii); }
  if (sheet.type !== 'stock' && sheet.type !== 'item') return;
  const t = e.target;
  const mo = t.closest('[data-sc-month]');
  if (mo) { stk.month = addMonths(stk.month, Number(mo.dataset.scMonth)); stk.day = ''; return drawStock(); }
  const cell = t.closest('[data-sc]');
  if (cell) { stk.day = stk.day === cell.dataset.sc ? '' : cell.dataset.sc; drawStock(); const v = $('[data-sc-val]'); if (v && matchMedia('(hover: hover)').matches) v.focus(); return; }
  const st = t.closest('[data-sc-step]');
  if (st) { const v = $('[data-sc-val]'); v.value = Math.max(0, Math.min(999, (Number.parseInt(v.value, 10) || 0) + Number(st.dataset.scStep))); return; }
  if (t.closest('[data-sc-save]')) {
    const raw = $('[data-sc-val]').value.trim();
    const n = raw === '' ? null : Number.parseInt(raw, 10);
    if (n !== null && !(n >= 0 && n <= 999)) return toast('Use a number from 0 to 999.', true);
    // An empty box clears the day, so it goes back to the every-day number.
    return saveStock(stk.day, n);
  }
  if (t.closest('[data-sc-none]')) return saveStock(stk.day, 0);
  if (t.closest('[data-dt-save]')) { const r = readPair('dt'); if (r.err) return toast(r.err, true); return saveTimes(stk.day, r.win); }
  if (t.closest('[data-dt-clear]')) return saveTimes(stk.day, null);
  if (t.closest('[data-wt-save]')) { const r = readPair('wt'); if (r.err) return toast(r.err, true); return saveTimes('', r.win); }
  if (t.closest('[data-wt-clear]')) return saveTimes('', null);
  if (t.closest('[data-sc-clear]')) return saveStock(stk.day, null);
  const oh = t.closest('[data-oh-save]');
  if (oh) {
    const raw = $(`[data-oh="${oh.dataset.ohSave}"]`).value.trim();
    const n = raw === '' ? null : Number.parseInt(raw, 10);
    if (n !== null && !(n >= 0 && n <= 9999)) return toast('Use a number from 0 to 9999.', true);
    return saveOnHand(oh.dataset.ohSave, n);
  }
  if (t.closest('[data-sc-def-save]')) {
    const raw = $('[data-sc-def]').value.trim();
    const n = raw === '' ? 0 : Number.parseInt(raw, 10);
    if (!(n >= 0 && n <= 999)) return toast('Use a number from 0 to 999.', true);
    return saveStock('', n);
  }
});
$('[data-sheet]').addEventListener('keydown', e => {
  if (!sheet || (sheet.type !== 'stock' && sheet.type !== 'item') || e.key !== 'Enter') return;
  if (e.target.closest('[data-stock-sec]')) e.preventDefault();
  if (e.target.matches('[data-sc-val]')) { e.preventDefault(); $('[data-sc-save]').click(); }
  if (e.target.matches('[data-sc-def]')) { e.preventDefault(); $('[data-sc-def-save]').click(); }
  if (e.target.matches('[data-oh]')) { e.preventDefault(); $(`[data-oh-save="${e.target.dataset.oh}"]`).click(); }
});

function rerenderMenu(scrollTo) {
  transition(() => {
    renderMenu();
    renderChrome();
    if (scrollTo) { const el = document.getElementById(scrollTo); if (el) el.scrollIntoView({ block: 'center' }); }
  }, 'fade');
}

/* ---------- Hours ---------- */
const dayOptions = sel => WEEK.map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${DAY_NAMES[k]}</option>`).join('');

function renderHours() {
  const h = S.hours;
  V('hours').innerHTML = `
  <div class="pg-head"><h1 class="pg-title">Hours</h1></div>
  <p class="pg-lede">When and where customers can pick up their orders.</p>
  <div class="set">
    <section class="set-row">
      <div class="set-label"><h2>Kitchen pickup</h2><p>${esc(h.kitchen.address)}. Customers can only choose days that are on.</p></div>
      <ul class="week">
        ${WEEK.map(d => `<li class="wk${h.kitchen.days[d].open ? '' : ' off'}" data-day="${d}">
          <span class="wk-day">${DAY_NAMES[d]}</span>
          ${sw(h.kitchen.days[d].open, 'data-hd="open"', `Open on ${DAY_NAMES[d]}`)}
          <span class="wk-times">
            <input class="fld time" type="time" data-hd="from" value="${esc(h.kitchen.days[d].from)}" aria-label="${DAY_NAMES[d]} opens">
            <span>to</span>
            <input class="fld time" type="time" data-hd="to" value="${esc(h.kitchen.days[d].to)}" aria-label="${DAY_NAMES[d]} closes">
          </span>
          <span class="wk-closed">Closed</span>
        </li>`).join('')}
      </ul>
    </section>
    <section class="set-row">
      <div class="set-label"><h2>Pickup times</h2><p>Customers pick a time inside your hours. Set a limit so you don't get too many orders at once.</p></div>
      <div class="f grid2 slots">
        <label><span class="lbl">Time choices every</span><select class="fld" data-slot="minutes">${[[0, 'No set times'], [15, '15 minutes'], [30, '30 minutes'], [60, 'Hour']].map(([v, t]) => `<option value="${v}"${slotSettings(h).minutes === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label><span class="lbl">Most orders per time</span><select class="fld" data-slot="max"${slotSettings(h).minutes ? '' : ' disabled'}>${[0, 1, 2, 3, 4, 5, 6, 8, 10, 15, 20].map(v => `<option value="${v}"${slotSettings(h).max === v ? ' selected' : ''}>${v ? v : 'No limit'}</option>`).join('')}</select></label>
      </div>
    </section>
    <section class="set-row">
      <div class="set-label"><h2>Note for customers</h2><p>Shows with today's hours on the website, like a holiday closure. Leave it empty to hide it.</p></div>
      <div><textarea class="fld serif" data-notice rows="2" maxlength="240" data-grow placeholder="Closed December 24 to 26. Back on the 27th.">${esc(h.notice || '')}</textarea>
      <p class="count" data-notice-count>${(h.notice || '').length} / 240</p></div>
    </section>
    <section class="set-row">
      <div class="set-label"><h2>Farmers markets</h2><p>Where you are on weekends. Customers can pick up there too.</p></div>
      <div>
        <ul class="mk-list">${h.markets.map((m, i) => `<li><button type="button" class="mk" data-market="${i}">
          <span class="mk-when">${esc(DAY_NAMES[m.day])}s<small>${esc(fmtRange(m.from, m.to))}</small></span>
          <span class="mk-what"><strong>${esc(m.name || 'Unnamed market')}</strong><small>${esc([m.place, m.address].filter(Boolean).join(', '))}</small></span>
          ${m.confirmed ? '' : '<span class="mk-flag">To confirm</span>'}
        </button></li>`).join('')}</ul>
        ${h.markets.length < 8 ? '<button type="button" class="add-line" data-add-market><span aria-hidden="true">+</span>Add a market</button>' : ''}
      </div>
    </section>
  </div>`;
  $$('[data-grow]', V('hours')).forEach(grow);
}

V('hours').addEventListener('input', e => {
  const t = e.target;
  const row = t.closest('[data-day]');
  if (row && t.dataset.hd && t.dataset.hd !== 'open') {
    S.hours.kitchen.days[row.dataset.day][t.dataset.hd] = t.value;
    return queue('hours');
  }
  if (t.matches('[data-notice]')) {
    S.hours.notice = t.value;
    grow(t);
    $('[data-notice-count]').textContent = `${t.value.length} / 240`;
    queue('hours');
  }
});
V('hours').addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.slot) {
    S.hours.slots = { ...slotSettings(S.hours), [t.dataset.slot]: Number(t.value) };
    const max = $('[data-slot="max"]', V('hours'));
    if (max) max.disabled = !S.hours.slots.minutes;
    return queue('hours');
  }
  const row = t.closest('[data-day]');
  if (row && t.dataset.hd === 'open') {
    S.hours.kitchen.days[row.dataset.day].open = t.checked;
    row.classList.toggle('off', !t.checked);
    queue('hours');
  }
});
V('hours').addEventListener('click', e => {
  const m = e.target.closest('[data-market]');
  if (m) return openMarketSheet(Number(m.dataset.market));
  if (e.target.closest('[data-add-market]')) return openMarketSheet(-1);
});

function openMarketSheet(i) {
  const isNew = i < 0;
  const m = isNew ? { id: '', name: '', day: 'sat', from: '09:00', to: '13:00', place: '', address: '', note: '', confirmed: false } : S.hours.markets[i];
  openSheet({ type: 'market', i }, `<form class="sh-form" data-market-form novalidate>
    ${sheetHead('Farmers market', isNew ? 'New market' : m.name)}
    <div class="sh-body">
      <div class="f"><label class="lbl" for="m-name">Market name</label><input class="fld serif" id="m-name" name="name" value="${esc(m.name)}" required></div>
      <div class="f grid3">
        <label><span class="lbl">Day</span><select class="fld" name="day">${dayOptions(m.day)}</select></label>
        <label><span class="lbl">From</span><input class="fld" type="time" name="from" value="${esc(m.from)}"></label>
        <label><span class="lbl">To</span><input class="fld" type="time" name="to" value="${esc(m.to)}"></label>
      </div>
      <div class="f"><label class="lbl" for="m-place">Spot at the market <span>optional</span></label><input class="fld" id="m-place" name="place" value="${esc(m.place)}" placeholder="Like Historic Train Station"></div>
      <div class="f"><label class="lbl" for="m-address">Address</label><input class="fld" id="m-address" name="address" value="${esc(m.address)}"></div>
      <div class="f"><label class="lbl" for="m-note">Note for customers <span>optional</span></label><input class="fld" id="m-note" name="note" value="${esc(m.note)}" placeholder="Like Closed on Thanksgiving weekend"></div>
      <label class="check"><input type="checkbox" name="confirmed"${m.confirmed ? ' checked' : ''}><span>Details confirmed with the market<small>Hides the red "to confirm" note on the website.</small></span></label>
      <p class="ow-err" data-sheet-err></p>
    </div>
    <footer class="sh-foot">
      ${isNew ? '<span></span>' : '<button type="button" class="btn text danger-text" data-del-market>Remove market</button>'}
      <span class="row-btns"><button type="button" class="btn text" data-close-sheet>Cancel</button><button type="submit" class="btn primary">${isNew ? 'Add market' : 'Save'}</button></span>
    </footer>
  </form>`);
}

/* Sheet events (item, section, market) */
$('[data-sheet]').addEventListener('click', async e => {
  const box = e.currentTarget;
  if (e.target.closest('[data-close-sheet]')) return closeSheet();
  if (!sheet) return;
  if (e.target.closest('[data-add-price]')) {
    $('[data-prices]', box).insertAdjacentHTML('beforeend', priceRow());
    $$('.pr-row', box).pop().querySelector('input').focus();
    return;
  }
  const delPrice = e.target.closest('[data-del-price]');
  if (delPrice) { if ($$('.pr-row', box).length > 1) delPrice.closest('.pr-row').remove(); return; }
  if (e.target.closest('[data-sheet-photo-del]')) { delete sheet.item.photo; $('[data-sheet-photo]', box).innerHTML = sheetPhotoHTML(); return; }

  const im = e.target.closest('[data-item-move]');
  if (im) {
    const { gi, ii } = sheet;
    const items = S.content.menu[gi].items;
    const j = ii + Number(im.dataset.itemMove);
    [items[ii], items[j]] = [items[j], items[ii]];
    queue('content');
    closeSheet();
    rerenderMenu(`sec-${gi}`);
    return;
  }
  const sm = e.target.closest('[data-sec-move]');
  if (sm) {
    const { gi } = sheet;
    const j = gi + Number(sm.dataset.secMove);
    [S.content.menu[gi], S.content.menu[j]] = [S.content.menu[j], S.content.menu[gi]];
    queue('content');
    closeSheet();
    rerenderMenu(`sec-${j}`);
    return;
  }
  if (e.target.closest('[data-del-item]')) {
    const { gi, ii } = sheet;
    const name = S.content.menu[gi].items[ii].name;
    if (!(await ask({ title: `Remove ${name}?`, text: 'It comes off the menu once you publish.', ok: 'Remove item', danger: true }))) return;
    S.content.menu[gi].items.splice(ii, 1);
    queue('content'); closeSheet(); rerenderMenu();
    return;
  }
  if (e.target.closest('[data-del-sec]')) {
    const { gi } = sheet;
    const g = S.content.menu[gi];
    if (!(await ask({ title: `Remove ${g.group}?`, text: `${plural(g.items.length, 'item')} in it come off the menu once you publish.`, ok: 'Remove section', danger: true }))) return;
    S.content.menu.splice(gi, 1);
    queue('content'); closeSheet(); rerenderMenu();
    return;
  }
  if (e.target.closest('[data-del-market]')) {
    const { i } = sheet;
    if (!(await ask({ title: `Remove ${S.hours.markets[i].name || 'this market'}?`, text: 'It comes off the website once you publish.', ok: 'Remove market', danger: true }))) return;
    S.hours.markets.splice(i, 1);
    queue('hours'); closeSheet(); transition(renderHours, 'fade');
  }
});

$('[data-sheet]').addEventListener('input', e => { if (e.target.matches('[data-grow]')) grow(e.target); });
// While editing an item, show the change in the live preview before Save.
$('[data-sheet]').addEventListener('input', e => {
  if (!sheet || sheet.type !== 'item' || sheet.ii < 0 || !lp.ready || e.target.closest('[data-stock-sec]')) return;
  const f = e.target.closest('form');
  if (!f) return;
  clearTimeout(lp.itemTimer);
  lp.itemTimer = setTimeout(() => {
    const c = clone(S.content);
    const it = c.menu[sheet.gi].items[sheet.ii];
    const sizes = $$('.pr-row', f).map(r => ({ id: slug(r.querySelector('[name="label"]').value || 'each'), label: r.querySelector('[name="label"]').value.trim() || 'Each', price: Number(r.querySelector('[name="price"]').value) || 0 }));
    const flavors = f.elements.flavors.value.split('\n').map(x => x.trim()).filter(Boolean).map(n => ({ id: slug(n), name: n }));
    Object.assign(it, { name: f.elements.name.value.trim() || it.name, sub: f.elements.sub.value.trim(), desc: f.elements.desc.value.trim(), sizes: sizes.length ? sizes : it.sizes });
    if (flavors.length) it.flavors = flavors; else delete it.flavors;
    const pd = Number(f.elements.prepDays.value); if (pd !== 1) it.prepDays = pd; else delete it.prepDays;
    const sv = f.elements.serve.value; if (sv) it.serve = sv === 'both' ? ['hot', 'frozen'] : [sv]; else delete it.serve;
    lp.itemLive = true;
    lp.last = '';
    lpPost({ type: 'gv-content', content: c });
  }, 120);
});

$('[data-sheet]').addEventListener('change', async e => {
  if (!e.target.matches('[data-sheet-file]') || !e.target.files[0] || !sheet) return;
  const box = $('[data-sheet-photo]');
  box.classList.add('busy');
  try {
    const src = await upload(e.target.files[0]);
    if (!sheet) return;
    sheet.item.photo = { src, alt: sheet.item.name || 'A photo of this item' };
    box.innerHTML = sheetPhotoHTML();
  } catch (err) { toast(err.message, true); }
  finally { box.classList.remove('busy'); }
});

$('[data-sheet]').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  const err = $('[data-sheet-err]');
  const fail = msg => { err.textContent = msg; err.classList.remove('shake'); void err.offsetWidth; err.classList.add('shake'); };

  if (sheet.type === 'item') {
    const name = f.elements.name.value.trim();
    const sizes = $$('.pr-row', f).map(r => ({ label: r.querySelector('[name="label"]').value.trim() || 'Each', price: r.querySelector('[name="price"]').value }));
    if (!name) { fail('Give it a name.'); f.elements.name.focus(); return; }
    if (sizes.some(z => z.price === '' || Number(z.price) < 0)) { fail('Every size needs a price.'); return; }
    const { gi, ii, item: old } = sheet;
    const known = new Map((old.flavors || []).map(x => [x.name, x.id]));
    const flavors = f.elements.flavors.value.split('\n').map(x => x.trim()).filter(Boolean).map(n => ({ id: known.get(n) || slug(n), name: n }));
    const ids = new Set(allItems().map(x => x.it.id));
    let id = old.id;
    if (!id) { id = slug(name) || 'item'; while (ids.has(id)) id += '-2'; }
    // Stock and pickup hours were saved live from the calendar while this was open; keep those.
    const cur = ii >= 0 ? S.content.menu[gi].items[ii] : {};
    const kept = {};
    for (const k of ['maxPerDay', 'stock', 'window', 'windows']) { delete old[k]; if (cur[k] !== undefined) kept[k] = cur[k]; }
    const item = { ...old, ...kept, id, name, sub: f.elements.sub.value.trim(), desc: f.elements.desc.value.trim(), sizes: sizes.map(z => ({ ...z, price: Number(z.price) })) };
    if (item.photo && (!item.photo.alt || item.photo.alt === 'A photo of this item')) item.photo.alt = name;
    if (flavors.length) item.flavors = flavors; else delete item.flavors;
    const pd = Number(f.elements.prepDays.value);
    if (pd !== 1) item.prepDays = pd; else delete item.prepDays;
    const sv = f.elements.serve.value;
    if (sv) item.serve = sv === 'both' ? ['hot', 'frozen'] : [sv]; else delete item.serve;
    if (ii >= 0) S.content.menu[gi].items[ii] = item; else S.content.menu[gi].items.push(item);
    queue('content', 200);
    closeSheet();
    rerenderMenu();
    toast(ii >= 0 ? `${name} saved to your draft.` : `${name} added to your draft.`);
    return;
  }

  if (sheet.type === 'section') {
    const group = f.elements.group.value.trim();
    if (!group) { fail('Give the section a name.'); f.elements.group.focus(); return; }
    const { gi } = sheet;
    if (gi >= 0) Object.assign(S.content.menu[gi], { group, blurb: f.elements.blurb.value.trim() });
    else S.content.menu.push({ group, blurb: f.elements.blurb.value.trim(), items: [] });
    queue('content', 200);
    closeSheet();
    rerenderMenu(gi >= 0 ? `sec-${gi}` : `sec-${S.content.menu.length - 1}`);
    return;
  }

  if (sheet.type === 'reviews') {
    const link = f.elements.link.value.trim();
    if (link && !/^https?:\/\/\S+$/.test(link) && !/^ChIJ[\w-]{10,}$/.test(link)) { fail('Paste the review link (starting with https://) or the Place ID (starting with ChIJ).'); f.elements.link.focus(); return; }
    if (!f.elements.msg.value.trim()) { fail('Write the text first.'); return; }
    const cfg = rv.get();
    rv.set({ ...cfg, on: f.elements.on.checked, link, delay: Number(f.elements.delay.value), msg: f.elements.msg.value.trim(), subject: f.elements.subject.value.trim() || RV_DEFAULT.subject });
    if (!S.status.practice) api('/api/review', { op: 'settings', link }).catch(() => {});
    closeSheet();
    refreshOrderBody('fade');
    toast(f.elements.on.checked ? 'Review texts saved.' : 'Review texts are off.');
    return;
  }

  if (sheet.type === 'market') {
    const v = n => f.elements[n].value.trim();
    if (!v('name')) { fail('Give the market a name.'); f.elements.name.focus(); return; }
    if (!v('from') || !v('to') || v('from') >= v('to')) { fail('Closing time needs to be after opening time.'); return; }
    const { i } = sheet;
    const m = { id: i >= 0 ? S.hours.markets[i].id : '', name: v('name'), day: v('day'), from: v('from'), to: v('to'), place: v('place'), address: v('address'), note: v('note'), confirmed: f.elements.confirmed.checked };
    if (i >= 0) S.hours.markets[i] = m; else S.hours.markets.push(m);
    queue('hours', 200);
    closeSheet();
    transition(renderHours, 'fade');
  }
});

/* ---------- Website ---------- */
const SITE = [
  { id: 'announce', title: 'Announcement bar', about: 'A thin strip across the top of every page. Leave it empty and it disappears.', copy: ['announcement'] },
  { id: 'top', title: 'Top of the home page', about: 'The first thing people read.', copy: ['heroSince', 'heroTitle', 'heroSub'] },
  { id: 'story', title: 'Our story', about: 'The family story and its two photos.', copy: ['storyTitle', 'storyDate', 'storyBody', 'signName', 'signRole'], photos: ['story1', 'story2'] },
  { id: 'menuhead', title: 'Above the menu', about: 'The heading over the menu. Items themselves are in the Menu tab.', copy: ['menuKicker', 'menuTitle', 'menuIntro', 'menuFlag'] },
  { id: 'markets', title: 'Markets and food photos', about: 'The weekend section, with the row of food photos.', copy: ['marketsTitle'], gallery: true },
  { id: 'insta', title: 'Instagram', about: 'The line above the Instagram link.', copy: ['igLine'] },
  { id: 'hourspage', title: 'Hours page', about: 'Text on the separate hours page.', copy: ['hoursIntro', 'kitchenNote', 'marketsNote'] },
  { id: 'footer', title: 'Bottom of every page', about: 'The trailer photo and the note on the Find us card.', copy: ['footerNote'], photos: ['trailer'] }
];

function copyInput(key, alone = false) {
  const f = copyField(key);
  const v = S.content.copy[key] ?? '';
  return `<div class="f">
    <label class="${alone ? 'sr-only' : 'lbl'}" for="w-${key}">${esc(f.label)}</label>
    ${f.hint && !alone ? `<p class="hint">${esc(f.hint)}</p>` : ''}
    ${f.type === 'line'
      ? `<input class="fld serif" id="w-${key}" data-copy-key="${key}" type="text" value="${esc(v)}">`
      : `<textarea class="fld serif${f.type === 'long' ? ' long' : ''}" id="w-${key}" data-copy-key="${key}" rows="2" data-grow>${esc(v)}</textarea>`}
  </div>`;
}

function slotHTML(key) {
  const p = S.content.photos[key];
  const label = PHOTO_SLOTS.find(s => s.key === key).label;
  return `<figure class="slot" data-slot="${key}">
    <div class="slot-img"><img src="${esc(p.src)}" alt=""><label class="slot-swap file">Replace${fileInput('data-slot-file')}</label></div>
    <figcaption>
      <span class="lbl">${esc(label)}</span>
      <input class="fld serif sm" data-slot-field="caption" value="${esc(p.caption || '')}" placeholder="Handwritten caption" aria-label="Caption for ${esc(label)}">
      <details class="alt"><summary>Describe it for screen readers</summary><input class="fld sm" data-slot-field="alt" value="${esc(p.alt || '')}" aria-label="Description for ${esc(label)}"></details>
    </figcaption>
  </figure>`;
}

function galleryHTML() {
  const goods = S.content.photos.goods;
  return `<div class="f"><span class="lbl">Food photos</span><p class="hint">In this order on the page. Up to ${MAX_GOODS}.</p>
    <div class="gallery">
      ${goods.map((g, i) => `<figure class="gl" data-g="${i}" style="--vtn: gl-${esc(g.src.replace(/[^a-z0-9]/gi, '').slice(-40))}">
        <div class="gl-img"><img src="${esc(g.src)}" alt="">
          <div class="gl-tools">
            <button type="button" class="gl-btn" data-g-move="-1" aria-label="Move earlier" ${i === 0 ? 'disabled' : ''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5"/></svg></button>
            <label class="gl-btn file" aria-label="Replace photo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10a6 6 0 0 1 10.5-4M16 10a6 6 0 0 1-10.5 4M14 3v3h-3M6 17v-3h3"/></svg>${fileInput('data-g-file')}</label>
            <button type="button" class="gl-btn" data-g-del aria-label="Remove photo"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg></button>
            <button type="button" class="gl-btn" data-g-move="1" aria-label="Move later" ${i === goods.length - 1 ? 'disabled' : ''}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5"/></svg></button>
          </div>
        </div>
        <input class="fld serif sm" data-g-caption value="${esc(g.caption || '')}" placeholder="Caption" aria-label="Caption for photo ${i + 1}">
      </figure>`).join('')}
      ${goods.length < MAX_GOODS ? `<label class="gl-add file"><span aria-hidden="true">+</span>Add photos${fileInput('data-gallery-add', true)}</label>` : ''}
    </div></div>`;
}

function renderSite() {
  V('site').innerHTML = `
  <div class="pg-head"><h1 class="pg-title">Website</h1></div>
  <p class="pg-lede">Every word and photo on the site, in the order the home page reads.</p>
  <div class="pg-cols">
    <nav class="pg-index" aria-label="Parts of the website"><a href="#ws-ordering" class="on">Online ordering</a>${SITE.map(b => `<a href="#ws-${b.id}">${esc(b.title)}</a>`).join('')}</nav>
    <div class="pg-body set">
      <section class="set-row" id="ws-ordering">
        <div class="set-label"><h2>Online ordering</h2><p>While it says coming soon, the menu shows without order buttons, and customers are asked to call or text. Signed in here, you can still test ordering on the site. Online payments go through Square.</p></div>
        <div class="set-fields">
          <div class="f"><label class="lbl" for="ordering">On the website</label>
            <select class="fld" id="ordering" data-ordering-pick>
              <option value="soon"${S.content.ordering === 'on' ? '' : ' selected'}>Coming soon: menu only</option>
              <option value="on"${S.content.ordering === 'on' ? ' selected' : ''}>Taking orders online</option>
            </select>
          </div>
          <p class="hint">Customers pay online through Square when they order.</p>
        </div>
      </section>
      ${SITE.map(b => `<section class="set-row" id="ws-${b.id}">
        <div class="set-label"><h2>${esc(b.title)}</h2><p>${esc(b.about)}</p></div>
        <div class="set-fields">
          ${b.copy.map(k => copyInput(k, b.copy.length === 1 && !b.photos && !b.gallery)).join('')}
          ${b.photos ? `<div class="f"><span class="lbl">${b.photos.length > 1 ? 'Photos' : 'Photo'}</span><div class="slots">${b.photos.map(slotHTML).join('')}</div></div>` : ''}
          ${b.gallery ? `<div data-gallery>${galleryHTML()}</div>` : ''}
        </div>
      </section>`).join('')}
    </div>
  </div>`;
  $$('[data-grow]', V('site')).forEach(grow);
  watchIndex(V('site'));
}

function refreshGallery() {
  transition(() => { $('[data-gallery]').innerHTML = galleryHTML(); }, 'gallery');
}

V('site').addEventListener('input', e => {
  const t = e.target;
  if (t.matches('[data-grow]')) grow(t);
  if (t.dataset.copyKey) { S.content.copy[t.dataset.copyKey] = t.value; return queue('content'); }
  if (t.matches('[data-ordering-pick]')) { S.content.ordering = t.value === 'on' ? 'on' : 'soon'; lpSiteBlock('ordering'); return queue('content'); }
  const slot = t.closest('[data-slot]');
  if (slot && t.dataset.slotField) { S.content.photos[slot.dataset.slot][t.dataset.slotField] = t.value; return queue('content'); }
  const tile = t.closest('[data-g]');
  if (tile && t.matches('[data-g-caption]')) {
    const g = S.content.photos.goods[Number(tile.dataset.g)];
    g.caption = t.value;
    if (t.value.trim()) g.alt = t.value.trim();
    queue('content');
  }
});

V('site').addEventListener('change', async e => {
  const input = e.target;
  if (input.type !== 'file' || !input.files.length) return;
  const files = [...input.files];
  input.value = '';
  const busy = input.closest('.slot, .gl, .gl-add');
  busy.classList.add('busy');
  try {
    if (input.matches('[data-slot-file]')) {
      const key = input.closest('[data-slot]').dataset.slot;
      const src = await upload(files[0]);
      S.content.photos[key].src = src;
      const img = $('img', busy);
      img.classList.add('swap');
      img.onload = () => img.classList.remove('swap');
      img.src = src;
    } else if (input.matches('[data-g-file]')) {
      S.content.photos.goods[Number(input.closest('[data-g]').dataset.g)].src = await upload(files[0]);
      refreshGallery();
    } else if (input.matches('[data-gallery-add]')) {
      const room = MAX_GOODS - S.content.photos.goods.length;
      for (const f of files.slice(0, room)) S.content.photos.goods.push({ src: await upload(f), caption: '', alt: 'A photo from the bakery' });
      if (files.length > room) toast(`Only ${room} more fit. The gallery holds ${MAX_GOODS}.`, true);
      refreshGallery();
    }
    queue('content', 200);
    toast('Photo added to your draft.');
  } catch (err) { toast(err.message, true); }
  finally { busy.classList.remove('busy'); }
});

V('site').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const tile = b.closest('[data-g]');
  if (!tile) return;
  const i = Number(tile.dataset.g);
  const goods = S.content.photos.goods;
  if (b.matches('[data-g-move]')) {
    const j = i + Number(b.dataset.gMove);
    [goods[i], goods[j]] = [goods[j], goods[i]];
    queue('content');
    refreshGallery();
    return;
  }
  if (b.matches('[data-g-del]')) {
    if (!(await ask({ title: 'Remove this photo?', text: 'It comes off the website once you publish.', ok: 'Remove photo', danger: true }))) return;
    goods.splice(i, 1);
    queue('content');
    refreshGallery();
  }
});

/* ---------- Photos ---------- */
async function shrink(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error("That photo didn't open. Try a JPG or PNG."); }
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.84).split(',')[1];
}

async function upload(file) {
  const res = await api('/api/upload', { type: 'image/jpeg', data: await shrink(file) });
  return res.src;
}

/* ---------- Sign in ---------- */
async function loadAll() {
  const [draftC, liveC, draftH, liveH] = await Promise.all([
    api('/api/content?draft=1'),
    fetch('/api/content', { cache: 'no-store' }).then(r => r.json()),
    api('/api/hours?draft=1'),
    fetch('/api/hours', { cache: 'no-store' }).then(r => r.json()),
    loadOrders(),
    loadRatings()
  ]);
  S.content = upgradeContent(draftC.content || draftC);
  S.live = upgradeContent(liveC);
  S.hours = draftH.hours || draftH;
  S.liveHours = liveH;
  S.status = draftC.status || { any: false };
  withPractice();
}


/* ---------- Live preview beside Menu and Website (desktop only) ---------- */
// The website in a device frame. Edits are sent straight to it as he types, before they're even saved.
const LP_DEV = { desktop: { w: 1280, h: 800, label: 'Computer' }, ipad: { w: 820, h: 1180, label: 'Tablet' }, phone: { w: 390, h: 844, label: 'Phone' } };
const LP_SITE = { ordering: ['/', '#menu'], announce: ['/', 'top'], top: ['/', '.hero'], story: ['/', '#story'], menuhead: ['/', '#menu'], markets: ['/', '.markets'], insta: ['/', '.ig'], hourspage: ['/hours', 'top'], footer: ['/', '.site-foot'] };
const lpPref = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const lp = { on: lpPref('gv-lp', 'on') === 'on', dev: LP_DEV[lpPref('gv-lp-dev', 'desktop')] ? lpPref('gv-lp-dev', 'desktop') : 'desktop', page: '/', ready: false, last: '', target: null, el: null, timer: 0 };
const lpWide = matchMedia('(min-width: 1200px)');
const LP_ICON = {
  desktop: '<svg viewBox="0 0 22 18" aria-hidden="true"><rect x="1.5" y="1.5" width="19" height="12" rx="2"/><path d="M8 16.5h6M11 13.5v3"/></svg>',
  ipad: '<svg viewBox="0 0 18 22" aria-hidden="true"><rect x="2" y="1.5" width="14" height="19" rx="2.5"/><path d="M8 17.5h2"/></svg>',
  phone: '<svg viewBox="0 0 14 22" aria-hidden="true"><rect x="2" y="1.5" width="10" height="19" rx="2.5"/><path d="M6 4h2"/></svg>'
};

function lpBuild() {
  if (lp.el) return;
  const el = document.createElement('aside');
  el.className = 'lp';
  el.setAttribute('aria-label', 'Live preview of the website');
  el.innerHTML = `<header class="lp-head">
      <div class="lp-title"><strong>How it looks</strong><small>Before you publish</small></div>
      <div class="lp-seg" role="radiogroup" aria-label="Screen size"><span class="lp-seg-ink" aria-hidden="true"></span>${Object.entries(LP_DEV).map(([k, d]) => `<button type="button" role="radio" data-lp-dev="${k}" aria-checked="${lp.dev === k}">${d.label}</button>`).join('')}</div>
      <div class="lp-acts">
        <button type="button" class="lp-icon" data-lp-full title="Full screen preview" aria-label="Full screen preview"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 3h5v5M8 17H3v-5M17 3l-6 6M3 17l6-6"/></svg></button>
        <button type="button" class="lp-icon" data-lp-hide title="Hide preview" aria-label="Hide preview"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg></button>
      </div>
    </header>
    <div class="lp-stage" data-lp-stage>
      <div class="lp-device" data-lp-device data-dev="${lp.dev}">
        <div class="lp-screen" data-lp-screen><iframe data-lp-frame title="Website preview" tabindex="-1"></iframe></div>
      </div>
    </div>`;
  const show = document.createElement('button');
  show.type = 'button';
  show.className = 'lp-show';
  show.dataset.lpShow = '';
  show.innerHTML = '<span>Show how it looks</span>';
  $('[data-dash]').append(el, show);
  lp.el = el;
  lp.showBtn = show;
  el.addEventListener('click', e => {
    const d = e.target.closest('[data-lp-dev]');
    if (d) return lpDevice(d.dataset.lpDev);
    if (e.target.closest('[data-lp-hide]')) return lpToggle(false);
    if (e.target.closest('[data-lp-full]')) return openPreview(lp.page);
  });
  show.addEventListener('click', () => lpToggle(true));
  new ResizeObserver(() => lpFit(false)).observe($('[data-lp-stage]', el));
  lpWide.addEventListener('change', () => lpSync());
}

function lpToggle(on) {
  lp.on = on;
  try { localStorage.setItem('gv-lp', on ? 'on' : 'off'); } catch {}
  lpSync();
}

function lpDevice(dev) {
  if (!LP_DEV[dev] || dev === lp.dev) return;
  lp.dev = dev;
  try { localStorage.setItem('gv-lp-dev', dev); } catch {}
  $$('[data-lp-dev]', lp.el).forEach(b => b.setAttribute('aria-checked', String(b.dataset.lpDev === dev)));
  $('[data-lp-device]', lp.el).dataset.dev = dev;
  lpInk(true);
  lpFit(true);
  // The page reflows at the new width; keep the same part in view.
  setTimeout(() => lpFocus(lp.target && lp.target.sel, { instant: true }), 80);
}

function lpInk(animate) {
  const on = $(`[data-lp-dev="${lp.dev}"]`, lp.el);
  const ink = $('.lp-seg-ink', lp.el);
  if (!on || !ink) return;
  if (!animate) ink.style.transition = 'none';
  ink.style.width = `${on.offsetWidth}px`;
  ink.style.transform = `translateX(${on.offsetLeft}px)`;
  if (!animate) requestAnimationFrame(() => { ink.style.transition = ''; });
}

// Scale the device to fit the panel. Desktop fills the panel; iPad and phone show the whole device.
function lpFit(animate) {
  if (!lp.el || lp.el.hidden) return;
  const stage = $('[data-lp-stage]', lp.el);
  const dev = $('[data-lp-device]', lp.el);
  const screen = $('[data-lp-screen]', lp.el);
  const frame = $('[data-lp-frame]', lp.el);
  const W = stage.clientWidth - 40; const H = stage.clientHeight - 40;
  if (W < 50 || H < 50) return;
  const d = LP_DEV[lp.dev];
  const bez = lp.dev === 'phone' ? 7 : lp.dev === 'ipad' ? 8 : 0;
  const bar = 0;
  let s; let h = d.h;
  if (lp.dev === 'desktop') { s = W / d.w; h = Math.round((H - bar) / s); } else s = Math.min(W / (d.w + bez * 2), H / (d.h + bez * 2), 1);
  if (!animate) dev.classList.add('still');
  dev.style.width = `${Math.round(d.w * s + bez * 2)}px`;
  dev.style.height = `${Math.round(h * s + bez * 2 + bar)}px`;
  dev.style.padding = `${bar ? 0 : bez}px ${bez}px ${bez}px`;
  screen.style.width = `${Math.round(d.w * s)}px`;
  screen.style.height = `${Math.round(h * s)}px`;
  frame.style.width = `${d.w}px`;
  frame.style.height = `${h}px`;
  frame.style.transform = `scale(${s})`;
  if (!animate) requestAnimationFrame(() => requestAnimationFrame(() => dev.classList.remove('still')));
}

function lpPost(msg) {
  const f = lp.el && $('[data-lp-frame]', lp.el);
  if (f && f.contentWindow && lp.ready) f.contentWindow.postMessage(msg, location.origin);
}

function lpPush() {
  if (!lp.ready || !S.content || lp.itemLive) return;
  const json = JSON.stringify(S.content);
  if (json === lp.last) return;
  lp.last = json;
  lpPost({ type: 'gv-content', content: JSON.parse(json) });
}
function lpPushSoon() { clearTimeout(lp.timer); lp.timer = setTimeout(lpPush, 90); }

function lpFocus(sel, { flash = false, instant = false } = {}) {
  if (!sel) return;
  lpPost({ type: 'gv-focus', sel, flash, instant, center: sel.startsWith('[data-dish'), offset: lp.dev === 'phone' ? 70 : 90 });
}

// Show a part of a page: load the page if needed, then scroll to it.
function lpGo(page, sel, opts = {}) {
  lp.target = { page, sel, opts };
  if (!lp.el || lp.el.hidden) return;
  if (page !== lp.page || !$('[data-lp-frame]', lp.el).getAttribute('src')) {
    lp.page = page;
    lp.ready = false;
    $('[data-lp-frame]', lp.el).src = `${page}?preview=1`;
    return;
  }
  lpFocus(sel, opts);
}

function lpSync() {
  const want = lpWide.matches && (S.view === 'menu' || S.view === 'site');
  if (want) lpBuild();
  if (!lp.el) return;
  const open = want && lp.on;
  const was = !lp.el.hidden && document.body.classList.contains('lp-open');
  lp.el.hidden = !open;
  lp.showBtn.hidden = !(want && !lp.on);
  document.body.classList.toggle('lp-open', open);
  if (open && !was) {
    requestAnimationFrame(() => { lpFit(false); lpInk(false); lp.el.classList.add('in'); });
    if (S.view === 'menu') lpGo('/', '#menu', { instant: true });
    else lpGo(...(LP_SITE[lp.lastSite] || ['/', 'top']), { instant: true });
  } else if (!open) lp.el.classList.remove('in');
}

addEventListener('message', e => {
  if (e.origin !== location.origin || !e.data || e.data.type !== 'gv-ready' || !lp.el) return;
  const f = $('[data-lp-frame]', lp.el);
  if (e.source !== f.contentWindow) return;
  lp.ready = true;
  lp.last = '';
  lpPush();
  if (lp.target && lp.target.page === lp.page) setTimeout(() => lpFocus(lp.target.sel, { instant: true }), 60);
});

// Follow along in the Website tab: whatever block he is in shows in the preview.
function lpSiteBlock(id) {
  if (!LP_SITE[id] || lp.lastSite === id) return;
  lp.lastSite = id;
  lpGo(...LP_SITE[id], { flash: true });
}
V('site').addEventListener('focusin', e => { const row = e.target.closest('[id^="ws-"]'); if (row) lpSiteBlock(row.id.slice(3)); });
V('site').addEventListener('click', e => { const a = e.target.closest('.pg-index a[href^="#ws-"]'); if (a) lpSiteBlock(a.getAttribute('href').slice(4)); });

let pollTimer = null;
async function openDashboard(me) {
  S.studio = me.who === 'a';
  try { localStorage.setItem(HERE, '1'); } catch {}
  await loadAll();
  const wrap = $('[data-wait]');
  const app = $('[data-dash]');
  wrap.classList.add('leaving');
  let start = 'orders';
  try { start = sessionStorage.getItem('gv-dash-view') || 'orders'; } catch {}
  setTimeout(() => {
    wrap.hidden = true;
    app.hidden = false;
    show(start, { instant: true });
    renderChrome();
    requestAnimationFrame(() => requestAnimationFrame(() => app.classList.add('in')));
  }, reduced ? 0 : 240);
  // New website orders show up within about 15 seconds, and right away when he comes back to the tab.
  // It keeps checking in a background tab too (browsers slow that to about once a minute), so alerts still come.
  let busy = false;
  let lpTick = 0;
  const poll = async () => {
    if (busy) return;
    busy = true;
    try {
      const before = JSON.stringify(S.orders.map(o => o.id + o.status));
      await loadOrders(true);
      if (JSON.stringify(S.orders.map(o => o.id + o.status)) !== before) refreshOrderBody('fade'); else renderChrome();
      // New ratings: checked on every poll while Reviews is open, otherwise every fourth poll.
      lpTick = (lpTick + 1) % 4;
      // Square item list: checked about once a minute, so changes made in Square show up here.
      if (lpTick === 2) loadSquare();
      if (S.view === 'reviews' || lpTick === 0) {
        const had = JSON.stringify(S.ratingsMap || {});
        await loadRatings();
        if (S.view === 'reviews' && JSON.stringify(S.ratingsMap) !== had) renderReviews();
      }
    } finally { busy = false; }
  };
  clearInterval(pollTimer);
  pollTimer = setInterval(poll, 15000);
  if (!S.sqLoaded) { S.sqLoaded = true; loadSquare(); }
  window.addEventListener('focus', poll);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
}

// Signed in, but the data would not load: say so instead of a blank page.
function showDown() {
  const wait = $('.ow-login-wait');
  if (!wait) return;
  wait.innerHTML = `<img src="/logo.png" width="290" height="238" alt="">The dashboard could not load its data just now.<button type="button" class="btn soft" data-retry>Try again</button>`;
  wait.querySelector('[data-retry]').addEventListener('click', () => location.reload());
}

if (SITE_ORIGIN !== location.origin) $$('a.ow-brand, a.ow-live').forEach(a => { a.href = SITE_ORIGIN + '/'; });

// The password older versions kept in this browser
try { localStorage.removeItem('gv-owner'); sessionStorage.removeItem('gv-owner'); } catch {}

Login.start({ open: me => openDashboard(me).catch(showDown), unsaved });
