// Owner dashboard for Grandma Vera's.
// The shop: Today, Orders, Menu. The website: Words, Photos, Hours and markets.
// Website edits save on their own to a draft. Preview shows the draft; Publish puts it live.
import { DAY_NAMES, COPY_FIELDS, PHOTO_SLOTS, TZ, MAX_GOODS, slug, money, todayYMD, addDays, prettyDate, dayKey, fmtRange, upgradeContent } from './core.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const KEY = 'gv-owner';
const STATUS = { new: 'New', ready: 'Ready', 'picked-up': 'Picked up', cancelled: 'Cancelled' };
const AREA_NAMES = { menu: 'Menu', words: 'Words', photos: 'Photos', hours: 'Hours and markets' };

// Remembered on this device, so the owner only signs in once.
const store = {
  get() { try { return localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem(KEY, v); sessionStorage.setItem(KEY, v); } catch {} },
  clear() { try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch {} }
};
// The private link looks like /owner#key=...; the key never goes into the address the server sees.
const linkKey = (() => { const m = location.hash.match(/key=([^&]+)/); return m ? decodeURIComponent(m[1]) : ''; })();
if (linkKey) { store.set(linkKey); history.replaceState(null, '', '/owner'); }
let password = store.get();

const S = {
  view: 'today',
  content: null, live: null,
  hours: null, liveHours: null,
  orders: [], seen: new Set(),
  status: { any: false },
  ordersTab: 'upcoming', filter: 'all', query: '', checkedAt: null,
  save: 'idle', saveMsg: ''
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const V = name => $(`[data-v="${name}"]`);

/* ---------- Basics ---------- */
async function api(url, body) {
  const opts = body === undefined
    ? { headers: { 'x-owner-password': password }, cache: 'no-store' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-owner-password': password }, body: JSON.stringify(body) };
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) { store.clear(); location.reload(); throw new Error('signed out'); }
  if (!r.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

let toastTimer = null;
function toast(msg, bad = false) {
  if (msg === 'signed out') return;
  const t = $('[data-toast]');
  t.textContent = msg;
  t.classList.toggle('bad', bad);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3600);
}

// A calm confirm box instead of the browser's own.
function ask({ title, text = '', ok = 'OK', cancel = 'Go back', danger = false }) {
  return new Promise(resolve => {
    const m = $('[data-modal]');
    const last = document.activeElement;
    m.innerHTML = `<div class="ow-modal-card" role="alertdialog" aria-modal="true" aria-labelledby="m-title"${text ? ' aria-describedby="m-text"' : ''}>
      <h2 id="m-title">${esc(title)}</h2>
      ${text ? `<p id="m-text">${esc(text)}</p>` : ''}
      <div class="ow-modal-actions"><button type="button" class="ow-btn quiet" data-no>${esc(cancel)}</button><button type="button" class="ow-btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button></div>
    </div>`;
    m.hidden = false;
    requestAnimationFrame(() => m.classList.add('open'));
    const done = v => {
      m.classList.remove('open');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => { m.hidden = true; m.innerHTML = ''; if (last && last.focus) last.focus(); }, 160);
      resolve(v);
    };
    const onKey = e => { if (e.key === 'Escape') done(false); };
    document.addEventListener('keydown', onKey);
    m.onclick = e => {
      if (e.target.closest('[data-yes]')) done(true);
      else if (e.target.closest('[data-no]') || e.target === m) done(false);
    };
    setTimeout(() => $('[data-yes]', m).focus(), 40);
  });
}

const joinAnd = list => list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const orderTotal = o => (typeof o.total === 'number' ? o.total : (o.items || []).reduce((s, i) => s + (i.total || 0), 0));
const shortDate = d => prettyDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
const longDate = d => prettyDate(d, { weekday: 'long', month: 'long', day: 'numeric' });
const dayLabel = d => {
  const md = prettyDate(d, { month: 'short', day: 'numeric' });
  if (d === todayYMD()) return { big: 'Today', small: prettyDate(d, { weekday: 'long' }) + ', ' + md };
  if (d === addDays(todayYMD(), 1)) return { big: 'Tomorrow', small: prettyDate(d, { weekday: 'long' }) + ', ' + md };
  return { big: prettyDate(d, { weekday: 'long' }), small: prettyDate(d, { month: 'long', day: 'numeric' }) };
};
const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
const clock = d => new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(d);
const switchHTML = (on, attrs, label) => `<label class="ow-switch"><input type="checkbox" ${on ? 'checked' : ''} ${attrs} aria-label="${esc(label)}"><span aria-hidden="true"></span></label>`;
const fileInput = (attrs, multiple = false) => `<input type="file" accept="image/jpeg,image/png,image/webp,image/heic" ${multiple ? 'multiple' : ''} ${attrs}>`;
const allItems = () => S.content.menu.flatMap((g, gi) => g.items.map((it, ii) => ({ it, gi, ii, group: g.group })));

/* ---------- Draft: what changed since the last publish ---------- */
const normMenu = menu => JSON.stringify((menu || []).map(g => ({
  g: g.group || '', b: g.blurb || '',
  i: (g.items || []).map(it => ({
    n: it.name || '', s: it.sub || '', d: it.desc || '', o: it.one || '',
    z: (it.sizes || []).map(z => [z.label || 'Each', Number(z.price)]),
    f: (it.flavors || []).map(f => f.name),
    p: it.photo ? it.photo.src : ''
  }))
})));
const normPhotos = c => JSON.stringify({ p: c.photos, i: allItemsOf(c).map(it => (it.photo ? it.photo.src + (it.photo.alt || '') : '')) });
const allItemsOf = c => (c.menu || []).flatMap(g => g.items || []);
const normHours = h => (h ? JSON.stringify({ d: h.kitchen.days, m: (h.markets || []).map(({ id, ...m }) => m), n: h.notice || '' }) : '');

function changedAreas() {
  const out = [];
  if (S.content && S.live) {
    if (normMenu(S.content.menu) !== normMenu(S.live.menu)) out.push('menu');
    if (JSON.stringify(S.content.copy) !== JSON.stringify(S.live.copy)) out.push('words');
    if (normPhotos(S.content) !== normPhotos(S.live)) out.push('photos');
  }
  if (S.hours && S.liveHours && normHours(S.hours) !== normHours(S.liveHours)) out.push('hours');
  return out;
}

/* ---------- Saving to the draft ---------- */
const timers = {};
const dirty = { content: false, hours: false };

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
    if (v.open && (!v.from || !v.to || v.from >= v.to)) return `${DAY_NAMES[d]}: the closing time needs to be after the opening time.`;
  }
  for (const m of S.hours.markets) {
    if (!String(m.name || '').trim()) return 'Each market needs a name.';
    if (!m.from || !m.to || m.from >= m.to) return `${m.name}: the closing time needs to be after the opening time.`;
  }
  return '';
}

function setSave(state, msg = '') {
  S.save = state;
  S.saveMsg = msg;
  renderChrome();
}

function queue(kind, delay = 700) {
  dirty[kind] = true;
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
    setSave('error', err.message);
    return false;
  }
}

async function flushAll() {
  const a = await flush('content');
  const b = await flush('hours');
  return a && b;
}

window.addEventListener('beforeunload', e => { if (dirty.content || dirty.hours) { flushAll(); e.preventDefault(); e.returnValue = ''; } });
document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });

/* ---------- Chrome: sidebar dots, badge and the publish bar ---------- */
function renderChrome() {
  const areas = changedAreas();
  $$('[data-dot]').forEach(d => { d.hidden = !areas.includes(d.dataset.dot); });
  const fresh = S.orders.filter(o => o.status === 'new' && o.pickup.date >= todayYMD()).length;
  const badge = $('[data-new-count]');
  badge.hidden = !fresh;
  badge.textContent = fresh;

  const hasDraft = S.status.any || dirty.content || dirty.hours;
  const state = $('[data-site-state]');
  state.className = 'ow-site-state' + (hasDraft ? ' is-draft' : '');
  state.innerHTML = hasDraft ? '<i></i>Draft changes, not live yet' : '<i></i>Website is up to date';

  const dock = $('[data-dock]');
  dock.hidden = !hasDraft;
  document.body.classList.toggle('has-dock', hasDraft);
  if (!hasDraft) return;
  const what = areas.length ? `You changed ${joinAnd(areas.map(a => AREA_NAMES[a]))}` : 'Your draft matches the website';
  const note = S.save === 'saving' ? 'Saving to your draft\u2026'
    : S.save === 'fix' ? S.saveMsg
    : S.save === 'error' ? `Not saved yet. ${S.saveMsg}`
    : 'Saved as a draft. Customers see it once you publish.';
  const bad = S.save === 'fix' || S.save === 'error';
  dock.innerHTML = `<div class="ow-dock-text"><strong>${esc(what)}</strong><span class="${bad ? 'bad' : ''}">${esc(note)}</span></div>
    <div class="ow-dock-btns">
      <button type="button" class="ow-btn dark-quiet" data-discard>Discard</button>
      <button type="button" class="ow-btn dark" data-preview-open>Preview changes</button>
      <button type="button" class="ow-btn light" data-publish>Publish</button>
    </div>`;
}

/* ---------- Navigation ---------- */
const RENDER = { today: () => renderToday(), orders: () => renderOrders(), menu: () => renderMenu(), words: () => renderWords(), photos: () => renderPhotos(), hours: () => renderHours() };

function show(name, anchor) {
  if (!RENDER[name]) name = 'today';
  S.view = name;
  try { sessionStorage.setItem('gv-dash-view', name); } catch {}
  $$('[data-view]').forEach(b => { if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  $$('[data-v]').forEach(s => { s.hidden = s.dataset.v !== name; });
  RENDER[name]();
  if (anchor) { const el = document.getElementById(anchor); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; } }
  window.scrollTo(0, 0);
  $('#dash-main').focus({ preventScroll: true });
}

document.addEventListener('click', async e => {
  const nav = e.target.closest('[data-view], [data-go]');
  if (nav && !nav.closest('[data-preview]')) { e.preventDefault(); show(nav.dataset.view || nav.dataset.go, nav.dataset.anchor); return; }
  if (e.target.closest('[data-signout]')) { await flushAll(); store.clear(); location.reload(); return; }
  if (e.target.closest('[data-publish]')) return publish(e.target.closest('[data-publish]'));
  if (e.target.closest('[data-discard]')) return discard();
  if (e.target.closest('[data-preview-open]')) return openPreview('/');
  const jump = e.target.closest('a[href^="#"]');
  if (jump && jump.closest('.ow-app')) {
    const el = document.getElementById(jump.getAttribute('href').slice(1));
    if (el) { e.preventDefault(); el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }
});

/* ---------- Publish, discard, preview ---------- */
async function publish(btn) {
  if (!(await flushAll())) { toast(S.saveMsg || 'Fix the highlighted problem first.', true); return; }
  $$('[data-publish]').forEach(b => { b.disabled = true; b.textContent = 'Publishing\u2026'; });
  try {
    const r = await api('/api/publish', { action: 'publish' });
    S.status = r.status;
    S.live = clone(S.content);
    S.liveHours = clone(S.hours);
    closePreview();
    setSave('idle');
    toast('Published. The website is up to date.');
  } catch (err) {
    toast(err.message, true);
    renderChrome();
  }
}

async function discard() {
  const areas = changedAreas();
  const ok = await ask({
    title: 'Throw away your draft?',
    text: `${areas.length ? `Your changes to ${joinAnd(areas.map(a => AREA_NAMES[a]))} will be lost. ` : ''}The website stays exactly as it is now.`,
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
    RENDER[S.view]();
    toast('Draft discarded. Nothing on the website changed.');
  } catch (err) { toast(err.message, true); }
}

function openPreview(path = '/') {
  const box = $('[data-preview]');
  const go = async () => {
    if (!(await flushAll())) { toast(S.saveMsg, true); return; }
    box.innerHTML = `<div class="ow-pv-bar">
      <div class="ow-pv-title"><strong>Preview</strong><span>How the website will look once you publish. Nothing here is live yet.</span></div>
      <div class="ow-pv-ctrl">
        <div class="ow-seg" role="group" aria-label="Which page"><button type="button" data-pv-page="/" aria-pressed="${path === '/'}">Home</button><button type="button" data-pv-page="/hours" aria-pressed="${path === '/hours'}">Hours page</button></div>
        <div class="ow-seg" role="group" aria-label="Screen size"><button type="button" data-pv-size="desk" aria-pressed="true">Computer</button><button type="button" data-pv-size="phone" aria-pressed="false">Phone</button></div>
      </div>
      <div class="ow-pv-act"><button type="button" class="ow-btn dark-quiet" data-pv-close>Back to editing</button><button type="button" class="ow-btn light" data-publish>Publish</button></div>
    </div>
    <div class="ow-pv-stage" data-pv-stage><div class="ow-pv-frame"><iframe title="Preview of the website" src="${path}?preview=1"></iframe></div></div>`;
    box.hidden = false;
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => box.classList.add('open'));
    $('[data-pv-close]', box).focus();
  };
  go();
}

function closePreview() {
  const box = $('[data-preview]');
  if (box.hidden) return;
  box.classList.remove('open');
  document.body.classList.remove('no-scroll');
  setTimeout(() => { box.hidden = true; box.innerHTML = ''; }, 200);
}

$('[data-preview]').addEventListener('click', e => {
  if (e.target.closest('[data-pv-close]')) return closePreview();
  const page = e.target.closest('[data-pv-page]');
  if (page) {
    $$('[data-pv-page]').forEach(b => b.setAttribute('aria-pressed', String(b === page)));
    $('iframe', e.currentTarget).src = `${page.dataset.pvPage}?preview=1`;
  }
  const size = e.target.closest('[data-pv-size]');
  if (size) {
    $$('[data-pv-size]').forEach(b => b.setAttribute('aria-pressed', String(b === size)));
    $('[data-pv-stage]').classList.toggle('phone', size.dataset.pvSize === 'phone');
  }
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('[data-modal]').hidden) return;
  if (!$('[data-panel]').hidden) return closePanel();
  if (!$('[data-preview]').hidden) closePreview();
});

/* ---------- Orders data ---------- */
async function loadOrders(announce = false) {
  try {
    const list = (await api('/api/orders')).orders || [];
    if (announce) {
      const fresh = list.filter(o => !S.seen.has(o.id) && o.status === 'new');
      if (fresh.length === 1) toast(`New order from ${fresh[0].customer.name}.`);
      else if (fresh.length > 1) toast(`${fresh.length} new orders came in.`);
    }
    S.orders = list;
    list.forEach(o => S.seen.add(o.id));
    S.checkedAt = new Date();
  } catch (err) { toast(err.message, true); }
}

function rerenderOrderViews() {
  if (S.view === 'today') renderToday();
  if (S.view === 'orders') renderOrderList();
  renderChrome();
}

async function setStatus(id, status) {
  const o = S.orders.find(x => x.id === id);
  if (!o) return;
  if (status === 'cancelled' && !(await ask({ title: `Cancel ${o.customer.name}'s order?`, text: `Order ${o.id}. Remember to call or text them so they know.`, ok: 'Cancel order', cancel: 'Keep order', danger: true }))) return;
  const before = o.status;
  o.status = status;
  rerenderOrderViews();
  try {
    await api('/api/orders', { id, status });
    toast(status === 'ready' ? `${o.customer.name}'s order is ready for pickup.` : status === 'picked-up' ? `${o.customer.name} picked up. All done.` : status === 'cancelled' ? `${o.id} cancelled.` : `${o.id} moved back.`);
  } catch (err) {
    o.status = before;
    rerenderOrderViews();
    toast(err.message, true);
  }
}

async function deleteOrder(id) {
  const o = S.orders.find(x => x.id === id);
  if (!o) return;
  if (!(await ask({ title: 'Delete this order for good?', text: `${o.customer.name}, ${o.id}. It disappears from your list and cannot be brought back.`, ok: 'Delete order', cancel: 'Keep it', danger: true }))) return;
  try {
    await api('/api/orders', { id, action: 'delete' });
    S.orders = S.orders.filter(x => x.id !== id);
    rerenderOrderViews();
    toast('Order deleted.');
  } catch (err) { toast(err.message, true); }
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-status]');
  if (b) return setStatus(b.dataset.id, b.dataset.status);
  const d = e.target.closest('[data-delete-order]');
  if (d) return deleteOrder(d.dataset.deleteOrder);
});

function actionsFor(o) {
  const btn = (status, label, cls) => `<button type="button" class="ow-btn ${cls}" data-status="${status}" data-id="${esc(o.id)}">${label}</button>`;
  if (o.status === 'new') return btn('cancelled', 'Cancel', 'quiet') + btn('ready', 'Mark ready', 'primary');
  if (o.status === 'ready') return btn('new', 'Not ready yet', 'quiet') + btn('picked-up', 'Picked up', 'primary');
  if (o.status === 'picked-up') return btn('ready', 'Undo', 'quiet');
  return `<button type="button" class="ow-btn quiet danger-text" data-delete-order="${esc(o.id)}">Delete</button>` + btn('new', 'Restore', 'quiet');
}

function ticket(o, { withDate = false } = {}) {
  const phone = String(o.customer.phone || '');
  const total = orderTotal(o);
  return `<article class="ow-ticket s-${esc(o.status)}" data-order="${esc(o.id)}">
    <div class="ow-t-who">
      <span class="ow-pill s-${esc(o.status)}">${STATUS[o.status] || 'New'}</span>
      <h3>${esc(o.customer.name)}</h3>
      <p class="ow-t-meta"><span class="ow-code">${esc(o.id)}</span><a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${esc(phone)}</a></p>
    </div>
    <ul class="ow-t-items">${(o.items || []).map(i => `<li><b>${i.qty}</b><span>${esc(i.name)}${i.size ? ` <em>${esc(i.size.toLowerCase())}</em>` : ''}</span></li>`).join('')}</ul>
    <div class="ow-t-where">
      <span>${esc(o.pickup.place)}</span>
      <small>${withDate ? `${esc(shortDate(o.pickup.date))}, ` : ''}${esc(o.pickup.window || '')}</small>
    </div>
    <div class="ow-t-end">
      <p class="ow-t-total"><strong>${money(total)}</strong><small>at pickup</small></p>
      <div class="ow-t-actions">${actionsFor(o)}</div>
    </div>
    ${o.notes ? `<p class="ow-t-note"><span>Note</span>${esc(o.notes)}</p>` : ''}
  </article>`;
}

function makeList(list) {
  const counts = new Map();
  for (const o of list) for (const i of o.items || []) {
    const k = `${i.name}${i.size ? `, ${i.size.toLowerCase()}` : ''}`;
    counts.set(k, (counts.get(k) || 0) + i.qty);
  }
  if (!counts.size) return '<p class="ow-note">Nothing to make yet.</p>';
  return `<ul class="ow-make">${[...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => `<li><b>${n}</b><span>${esc(k)}</span></li>`).join('')}</ul>`;
}

/* ---------- Today ---------- */
function openToday() {
  const d = todayYMD();
  const k = S.liveHours.kitchen.days[dayKey(d)];
  const lines = [];
  if (k && k.open) lines.push(`Kitchen, ${fmtRange(k.from, k.to)}`);
  for (const m of S.liveHours.markets.filter(x => x.day === dayKey(d))) lines.push(`${esc(m.name)}, ${fmtRange(m.from, m.to)}`);
  return lines;
}

function renderToday() {
  const today = todayYMD();
  const live = S.orders.filter(o => o.status !== 'cancelled' && o.pickup.date >= today);
  const toPack = live.filter(o => o.status === 'new').length;
  const toCollect = live.filter(o => o.status !== 'picked-up').reduce((s, o) => s + orderTotal(o), 0);
  const dates = [...new Set(live.filter(o => o.status !== 'picked-up').map(o => o.pickup.date))].sort();
  const next = dates[0];
  const nextOrders = next ? live.filter(o => o.pickup.date === next) : [];
  const open = openToday();
  const lede = live.length
    ? `${plural(live.length, 'order')} coming up${toPack ? `, ${toPack} still to pack` : ', all packed'}.`
    : 'No orders coming up yet. New ones show up here the moment they come in.';

  V('today').innerHTML = `
  <header class="ow-head">
    <div>
      <p class="ow-kicker">${esc(longDate(today))}</p>
      <h1>${greeting()}, Nathaniel.</h1>
      <p class="ow-lede">${lede}</p>
    </div>
    <div class="ow-head-actions"><span class="ow-checked">${S.checkedAt ? `Checked ${clock(S.checkedAt)}` : ''}</span><button type="button" class="ow-btn quiet" data-refresh>Refresh</button></div>
  </header>

  <div class="ow-ledger">
    <button type="button" data-go="orders"><span class="n">${live.length}</span><span class="l">Orders coming up</span></button>
    <button type="button" data-go="orders"><span class="n">${toPack}</span><span class="l">Still to pack</span></button>
    <button type="button" data-go="orders"><span class="n">${money(toCollect)}</span><span class="l">To collect at pickup</span></button>
    <button type="button" data-go="hours" class="open"><span class="n">${open.length ? open.join('<br>') : 'Closed today'}</span><span class="l">Open today</span></button>
  </div>

  <div class="ow-split">
    <section class="ow-card">
      <header class="ow-card-head">
        <div><h2>${next ? `Next pickups, ${esc(dayLabel(next).big.toLowerCase() === 'today' || dayLabel(next).big.toLowerCase() === 'tomorrow' ? dayLabel(next).big.toLowerCase() : dayLabel(next).big)}` : 'Next pickups'}</h2>${next ? `<p class="ow-note">${esc(dayLabel(next).small)}</p>` : ''}</div>
        ${live.length ? '<button type="button" class="ow-link" data-go="orders">All orders</button>' : ''}
      </header>
      ${nextOrders.length ? `<div class="ow-tickets compact">${nextOrders.map(o => ticket(o)).join('')}</div>` : '<div class="ow-empty"><p>When someone orders on the website, it lands here with their name, phone, pickup spot and what they want.</p></div>'}
    </section>
    <div class="ow-rail">
      ${next ? `<section class="ow-card">
        <header class="ow-card-head"><h2>To make for ${esc(shortDate(next))}</h2></header>
        ${makeList(nextOrders)}
      </section>` : ''}
      <section class="ow-card">
        <header class="ow-card-head"><h2>Sold out today?</h2><button type="button" class="ow-link" data-go="menu">Edit menu</button></header>
        <p class="ow-note">Switch an item off and it comes off the website right away. No need to publish.</p>
        <ul class="ow-soldout">
          ${allItems().map(({ it, gi, ii }) => `<li class="${it.hidden ? 'off' : ''}"><span>${esc(it.name)}${it.hidden ? '<small>Sold out</small>' : ''}</span>${switchHTML(!it.hidden, `data-soldout="${gi}.${ii}"`, `${it.name} on the menu`)}</li>`).join('')}
        </ul>
      </section>
    </div>
  </div>`;
}

V('today').addEventListener('click', async e => {
  if (!e.target.closest('[data-refresh]')) return;
  await loadOrders(true);
  renderToday();
  renderChrome();
  toast('Up to date.');
});

async function setSoldOut(gi, ii, onMenu) {
  const it = S.content.menu[gi].items[ii];
  const hidden = !onMenu;
  const apply = h => {
    if (h) it.hidden = true; else delete it.hidden;
    const liveItem = allItemsOf(S.live).find(x => x.id === it.id);
    if (liveItem) { if (h) liveItem.hidden = true; else delete liveItem.hidden; }
  };
  apply(hidden);
  if (S.view === 'today') renderToday(); else if (S.view === 'menu') updateMenuRow(gi, ii);
  try {
    const r = await api('/api/content', { op: 'soldout', id: it.id, hidden });
    S.status = r.status;
    toast(hidden ? `${it.name} is marked sold out on the website.` : `${it.name} is back on the website.`);
  } catch (err) {
    if (/not on the menu/i.test(err.message)) { queue('content'); return; }
    apply(!hidden);
    if (S.view === 'today') renderToday(); else if (S.view === 'menu') updateMenuRow(gi, ii);
    toast(err.message, true);
  }
}

document.addEventListener('change', e => {
  const q = e.target.closest('[data-soldout]');
  if (!q) return;
  const [gi, ii] = q.dataset.soldout.split('.').map(Number);
  setSoldOut(gi, ii, q.checked);
});

/* ---------- Orders ---------- */
function ordersBase() {
  const today = todayYMD();
  return S.orders.filter(o => (S.ordersTab === 'upcoming' ? o.pickup.date >= today : o.pickup.date < today));
}

function renderOrders() {
  const today = todayYMD();
  const up = S.orders.filter(o => o.pickup.date >= today).length;
  const past = S.orders.length - up;
  V('orders').innerHTML = `
  <header class="ow-head">
    <div><h1>Orders</h1><p class="ow-lede">Pickup only. Customers pay when they collect. Mark an order ready once it's packed.</p></div>
    <div class="ow-head-actions"><span class="ow-checked" data-checked>${S.checkedAt ? `Checked ${clock(S.checkedAt)}` : ''}</span><button type="button" class="ow-btn quiet" data-refresh-orders>Refresh</button></div>
  </header>
  <div class="ow-toolbar">
    <div class="ow-seg big" role="tablist" aria-label="Which orders">
      <button type="button" role="tab" data-otab="upcoming" aria-selected="${S.ordersTab === 'upcoming'}">Upcoming <span>${up}</span></button>
      <button type="button" role="tab" data-otab="past" aria-selected="${S.ordersTab === 'past'}">Past 30 days <span>${past}</span></button>
    </div>
    <label class="ow-search"><span class="sr-only">Search orders</span><input type="search" data-osearch value="${esc(S.query)}" placeholder="Search a name, phone or order code"></label>
  </div>
  <div class="ow-filters" data-ofilters role="group" aria-label="Show"></div>
  <div data-order-list></div>`;
  renderOrderList();
}

function renderOrderList() {
  const box = $('[data-order-list]');
  if (!box) return;
  const base = ordersBase();
  const count = s => base.filter(o => o.status === s).length;
  const filters = [['all', 'All', base.length], ['new', 'New', count('new')], ['ready', 'Ready', count('ready')], ['picked-up', 'Picked up', count('picked-up')], ['cancelled', 'Cancelled', count('cancelled')]];
  $('[data-ofilters]').innerHTML = filters.map(([k, label, n]) => `<button type="button" data-ofilter="${k}" aria-pressed="${S.filter === k}" class="${k !== 'all' ? `f-${k}` : ''}">${label}<span>${n}</span></button>`).join('');
  const ck = $('[data-checked]');
  if (ck && S.checkedAt) ck.textContent = `Checked ${clock(S.checkedAt)}`;

  const q = S.query.trim().toLowerCase();
  const list = base
    .filter(o => S.filter === 'all' || o.status === S.filter)
    .filter(o => !q || [o.customer.name, o.customer.phone, String(o.customer.phone).replace(/\D/g, ''), o.id, o.pickup.place, ...(o.items || []).map(i => i.name)].join(' ').toLowerCase().includes(q));
  const dates = [...new Set(list.map(o => o.pickup.date))].sort();
  if (S.ordersTab === 'past') dates.reverse();

  if (!dates.length) {
    const msg = q || S.filter !== 'all' ? 'No orders match. Try another search or show all.' : S.ordersTab === 'upcoming' ? 'No upcoming orders yet. They show up here as soon as a customer orders on the website.' : 'No orders in the last 30 days.';
    box.innerHTML = `<div class="ow-card ow-empty"><p>${msg}</p>${q || S.filter !== 'all' ? '<button type="button" class="ow-btn quiet" data-oclear>Show all orders</button>' : ''}</div>`;
    return;
  }
  box.innerHTML = dates.map(d => {
    const day = list.filter(o => o.pickup.date === d);
    const live = day.filter(o => o.status !== 'cancelled');
    const spots = [...new Set(live.map(o => o.pickup.place))];
    const lbl = dayLabel(d);
    return `<section class="ow-day">
      <header class="ow-day-head">
        <h2>${esc(lbl.big)}<span>${esc(lbl.small)}</span></h2>
        <p>${plural(live.length, 'order')}<i>\u00b7</i>${money(live.reduce((s, o) => s + orderTotal(o), 0))}${spots.length ? `<i>\u00b7</i>${esc(spots.join(', '))}` : ''}</p>
      </header>
      <div class="ow-day-body">
        <div class="ow-tickets">${day.map(o => ticket(o)).join('')}</div>
        <aside class="ow-prep"><h3>To make</h3>${makeList(live.filter(o => S.ordersTab === 'past' || o.status !== 'picked-up'))}</aside>
      </div>
    </section>`;
  }).join('');
}

V('orders').addEventListener('click', async e => {
  const t = e.target.closest('[data-otab]');
  if (t) { S.ordersTab = t.dataset.otab; S.filter = 'all'; renderOrders(); return; }
  const f = e.target.closest('[data-ofilter]');
  if (f) { S.filter = f.dataset.ofilter; renderOrderList(); return; }
  if (e.target.closest('[data-oclear]')) { S.filter = 'all'; S.query = ''; renderOrders(); return; }
  if (e.target.closest('[data-refresh-orders]')) { await loadOrders(true); renderOrders(); renderChrome(); toast('Up to date.'); }
});
V('orders').addEventListener('input', e => {
  if (!e.target.matches('[data-osearch]')) return;
  S.query = e.target.value;
  renderOrderList();
});

/* ---------- Menu ---------- */
function menuRow(it, gi, ii, count) {
  const photo = it.photo && it.photo.src;
  return `<div class="ow-mrow${it.hidden ? ' off' : ''}" data-ii="${ii}">
    <button type="button" class="ow-thumb${photo ? '' : ' empty'}" data-edit aria-label="${photo ? 'Change' : 'Add'} the photo for ${esc(it.name)}">${photo ? `<img src="${esc(photo)}" alt="" loading="lazy">` : '<span>Add photo</span>'}</button>
    <div class="ow-mitem">
      <strong>${esc(it.name)}${it.sub ? ` <i>${esc(it.sub)}</i>` : ''}</strong>
      <small>${it.flavors ? `${it.flavors.length} ${it.id === 'empanadas' ? 'fillings' : 'flavors'}: ${esc(it.flavors.slice(0, 3).map(f => f.name).join(', '))}${it.flavors.length > 3 ? '\u2026' : ''}` : esc(it.desc || 'No description yet')}</small>
    </div>
    <div class="ow-mprices">${it.sizes.map((z, zi) => `<label class="ow-price">${it.sizes.length > 1 ? `<span>${esc(z.label)}</span>` : ''}<b>$</b><input type="number" min="0" step="0.25" inputmode="decimal" value="${esc(z.price)}" data-price="${zi}" aria-label="${esc(it.name)} ${esc(z.label)} price"></label>`).join('')}</div>
    <div class="ow-mon">${switchHTML(!it.hidden, `data-soldout="${gi}.${ii}"`, `${it.name} on the menu`)}<span>${it.hidden ? 'Sold out' : 'On'}</span></div>
    <div class="ow-mtools">
      <button type="button" class="ow-btn quiet small" data-edit>Edit</button>
      <span class="ow-move">
        <button type="button" class="ow-icon" data-move="-1" aria-label="Move ${esc(it.name)} up" ${ii === 0 ? 'disabled' : ''}>\u2191</button>
        <button type="button" class="ow-icon" data-move="1" aria-label="Move ${esc(it.name)} down" ${ii === count - 1 ? 'disabled' : ''}>\u2193</button>
      </span>
    </div>
  </div>`;
}

function updateMenuRow(gi, ii) {
  const row = $(`[data-gi="${gi}"] [data-ii="${ii}"]`, V('menu'));
  if (!row) return;
  const g = S.content.menu[gi];
  row.outerHTML = menuRow(g.items[ii], gi, ii, g.items.length);
}

function renderMenu() {
  const c = S.content;
  const n = allItems().length;
  const off = allItems().filter(x => x.it.hidden).length;
  V('menu').innerHTML = `
  <header class="ow-head">
    <div><h1>Menu</h1><p class="ow-lede">${plural(n, 'item')} in ${plural(c.menu.length, 'section')}${off ? `, ${off} sold out` : ''}. Names, prices, descriptions and photos wait in your draft until you publish. Sold out switches work right away.</p></div>
    <div class="ow-head-actions"><button type="button" class="ow-btn quiet" data-add-section>Add a section</button></div>
  </header>
  <nav class="ow-jump" aria-label="Menu sections">${c.menu.map((g, gi) => `<a href="#sec-${gi}">${esc(g.group || 'Untitled')}<span>${g.items.length}</span></a>`).join('')}</nav>
  ${c.menu.map((g, gi) => `<section class="ow-card ow-msec" id="sec-${gi}" data-gi="${gi}">
    <header class="ow-msec-head">
      <div class="ow-msec-titles">
        <input class="ow-inline title" type="text" value="${esc(g.group)}" data-sec="group" aria-label="Section name" placeholder="Section name">
        <input class="ow-inline note" type="text" value="${esc(g.blurb || '')}" data-sec="blurb" placeholder="Add a short note under the section name" aria-label="Note under the section name">
      </div>
      <div class="ow-msec-tools">
        <button type="button" class="ow-icon" data-sec-move="-1" aria-label="Move ${esc(g.group)} up" ${gi === 0 ? 'disabled' : ''}>\u2191</button>
        <button type="button" class="ow-icon" data-sec-move="1" aria-label="Move ${esc(g.group)} down" ${gi === c.menu.length - 1 ? 'disabled' : ''}>\u2193</button>
        <button type="button" class="ow-link danger" data-sec-del>Remove section</button>
      </div>
    </header>
    <div class="ow-mrows">
      ${g.items.length ? `<div class="ow-mrow head" aria-hidden="true"><span>Photo</span><span>Item</span><span>Price</span><span>On the menu</span><span></span></div>` : ''}
      ${g.items.map((it, ii) => menuRow(it, gi, ii, g.items.length)).join('')}
    </div>
    <button type="button" class="ow-add" data-add-item>Add an item to ${esc(g.group || 'this section')}</button>
  </section>`).join('')}
  <section class="ow-card ow-square" aria-labelledby="sq-title">
    <div>
      <h2 id="sq-title">Square connection <span class="ow-soon">coming soon</span></h2>
      <p>Later, your menu, prices and online orders could sync with your Square account, so you only change things in one place.</p>
    </div>
    <button type="button" class="ow-btn quiet" disabled aria-disabled="true">Connect Square</button>
  </section>`;
}

V('menu').addEventListener('input', e => {
  const sec = e.target.closest('[data-gi]');
  if (!sec) return;
  const g = S.content.menu[Number(sec.dataset.gi)];
  if (e.target.dataset.sec) {
    g[e.target.dataset.sec] = e.target.value;
    if (e.target.dataset.sec === 'group') {
      const link = $(`.ow-jump a[href="#sec-${sec.dataset.gi}"]`);
      if (link) link.firstChild.textContent = e.target.value || 'Untitled';
    }
    queue('content');
    return;
  }
  const row = e.target.closest('[data-ii]');
  if (row && e.target.dataset.price !== undefined) {
    g.items[Number(row.dataset.ii)].sizes[Number(e.target.dataset.price)].price = e.target.value;
    queue('content');
  }
});

V('menu').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const sec = b.closest('[data-gi]');
  const gi = sec ? Number(sec.dataset.gi) : -1;
  const row = b.closest('[data-ii]');
  const ii = row ? Number(row.dataset.ii) : -1;
  const swap = (arr, a, c) => { [arr[a], arr[c]] = [arr[c], arr[a]]; };

  if (b.matches('[data-edit]')) return openItemPanel(gi, ii);
  if (b.matches('[data-add-item]')) return openItemPanel(gi, -1);
  if (b.matches('[data-move]')) { swap(S.content.menu[gi].items, ii, ii + Number(b.dataset.move)); queue('content'); renderMenu(); $(`[data-gi="${gi}"] [data-ii="${ii + Number(b.dataset.move)}"] [data-move="${b.dataset.move}"]`)?.focus(); return; }
  if (b.matches('[data-sec-move]')) { swap(S.content.menu, gi, gi + Number(b.dataset.secMove)); queue('content'); return renderMenu(); }
  if (b.matches('[data-sec-del]')) {
    const g = S.content.menu[gi];
    if (!(await ask({ title: `Remove ${g.group || 'this section'}?`, text: `${plural(g.items.length, 'item')} in it will come off the menu once you publish.`, ok: 'Remove section', danger: true }))) return;
    S.content.menu.splice(gi, 1); queue('content'); return renderMenu();
  }
  if (b.matches('[data-add-section]')) {
    S.content.menu.push({ group: 'New section', blurb: '', items: [] });
    queue('content'); renderMenu();
    const input = $$('[data-gi]', V('menu')).pop().querySelector('[data-sec="group"]');
    input.scrollIntoView({ block: 'center', behavior: 'smooth' }); input.focus(); input.select();
  }
});

/* Item panel */
let panel = null;
const priceRow = (z = { label: '', price: '' }) => `<div class="ow-p-price">
  <input class="ow-input" type="text" name="label" value="${esc(z.label)}" placeholder="Each" aria-label="Size name">
  <span class="ow-p-dollar">$</span><input class="ow-input" type="number" name="price" value="${esc(z.price)}" min="0" step="0.25" inputmode="decimal" aria-label="Price">
  <button type="button" class="ow-icon" data-del-price aria-label="Remove this size">\u00d7</button>
</div>`;

function panelPhotoHTML() {
  const p = panel.item.photo;
  return `<div class="ow-p-photo${p ? '' : ' empty'}">${p ? `<img src="${esc(p.src)}" alt="">` : '<span>No photo</span>'}</div>
    <div class="ow-p-photo-tools">
      <label class="ow-btn quiet small file">${p ? 'Replace photo' : 'Add a photo'}${fileInput('data-panel-file')}</label>
      ${p ? '<button type="button" class="ow-link danger" data-panel-photo-del>Remove photo</button>' : ''}
      <p class="ow-note">A real photo of this item. It shows small, next to the item on the menu.</p>
    </div>`;
}

function openItemPanel(gi, ii) {
  const isNew = ii < 0;
  const it = isNew ? { name: '', sub: '', desc: '', sizes: [{ label: 'Each', price: '' }] } : clone(S.content.menu[gi].items[ii]);
  panel = { gi, ii, item: it };
  const box = $('[data-panel]');
  box.innerHTML = `<form class="ow-pform" data-item-form novalidate>
    <header class="ow-p-head">
      <div><p class="ow-kicker">${esc(S.content.menu[gi].group)}</p><h2 id="panel-title">${isNew ? 'New item' : esc(it.name)}</h2></div>
      <button type="button" class="ow-icon big" data-close-panel aria-label="Close">\u00d7</button>
    </header>
    <div class="ow-p-body">
      <div class="ow-p-photo-row" data-panel-photo>${panelPhotoHTML()}</div>
      <div class="ow-field"><label class="ow-label" for="p-name">Name</label><input class="ow-input" id="p-name" name="name" value="${esc(it.name)}" required></div>
      <div class="ow-field"><label class="ow-label" for="p-sub">Small note in italics <span>optional</span></label><input class="ow-input" id="p-sub" name="sub" value="${esc(it.sub || '')}" placeholder="Like Moqueca"></div>
      <div class="ow-field"><label class="ow-label" for="p-desc">Description <span>optional</span></label><textarea class="ow-input" id="p-desc" name="desc" rows="2">${esc(it.desc || '')}</textarea></div>
      <div class="ow-field"><span class="ow-label">Prices</span><p class="ow-hint">One price, or one per size, like Small and Large.</p>
        <div data-prices>${it.sizes.map(priceRow).join('')}</div>
        <button type="button" class="ow-link" data-add-price>Add a size</button>
      </div>
      <div class="ow-field"><label class="ow-label" for="p-flavors">Fillings or flavors <span>one per line, optional</span></label><textarea class="ow-input" id="p-flavors" name="flavors" rows="${Math.max(3, (it.flavors || []).length + 1)}">${esc((it.flavors || []).map(f => f.name).join('\n'))}</textarea></div>
      <p class="ow-err" data-panel-err></p>
    </div>
    <footer class="ow-p-foot">
      ${isNew ? '<span></span>' : '<button type="button" class="ow-link danger" data-del-item>Remove from menu</button>'}
      <span class="ow-p-foot-btns"><button type="button" class="ow-btn quiet" data-close-panel>Cancel</button><button type="submit" class="ow-btn primary">${isNew ? 'Add item' : 'Done'}</button></span>
    </footer>
  </form>`;
  box.hidden = false;
  $('[data-shade]').hidden = false;
  requestAnimationFrame(() => { box.classList.add('open'); $('[data-shade]').classList.add('open'); });
  setTimeout(() => $('#p-name', box).focus(), 80);
}

function closePanel() {
  const box = $('[data-panel]');
  box.classList.remove('open');
  $('[data-shade]').classList.remove('open');
  setTimeout(() => { box.hidden = true; $('[data-shade]').hidden = true; box.innerHTML = ''; panel = null; }, 220);
}

$('[data-shade]').addEventListener('click', closePanel);

$('[data-panel]').addEventListener('click', async e => {
  const box = e.currentTarget;
  if (e.target.closest('[data-close-panel]')) return closePanel();
  if (e.target.closest('[data-add-price]')) {
    $('[data-prices]', box).insertAdjacentHTML('beforeend', priceRow());
    $$('.ow-p-price', box).pop().querySelector('input').focus();
    return;
  }
  const del = e.target.closest('[data-del-price]');
  if (del) { if ($$('.ow-p-price', box).length > 1) del.closest('.ow-p-price').remove(); return; }
  if (e.target.closest('[data-panel-photo-del]')) { delete panel.item.photo; $('[data-panel-photo]', box).innerHTML = panelPhotoHTML(); return; }
  if (e.target.closest('[data-del-item]')) {
    const { gi, ii } = panel;
    const name = S.content.menu[gi].items[ii].name;
    if (!(await ask({ title: `Remove ${name}?`, text: 'It comes off the menu once you publish.', ok: 'Remove item', danger: true }))) return;
    S.content.menu[gi].items.splice(ii, 1);
    queue('content'); closePanel(); renderMenu();
  }
});

$('[data-panel]').addEventListener('change', async e => {
  if (!e.target.matches('[data-panel-file]') || !e.target.files[0]) return;
  const row = $('[data-panel-photo]');
  row.classList.add('is-busy');
  try {
    const src = await upload(e.target.files[0]);
    if (!panel) return;
    panel.item.photo = { src, alt: panel.item.name || 'A photo of this item' };
    row.innerHTML = panelPhotoHTML();
  } catch (err) { toast(err.message, true); }
  finally { row.classList.remove('is-busy'); }
});

$('[data-panel]').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  const err = $('[data-panel-err]');
  const name = f.elements.name.value.trim();
  const sizes = $$('.ow-p-price', f).map(r => ({ label: r.querySelector('[name="label"]').value.trim() || 'Each', price: r.querySelector('[name="price"]').value }));
  if (!name) { err.textContent = 'Give it a name.'; f.elements.name.focus(); return; }
  if (sizes.some(z => z.price === '' || Number(z.price) < 0)) { err.textContent = 'Every size needs a price.'; return; }
  const { gi, ii, item: old } = panel;
  const known = new Map((old.flavors || []).map(x => [x.name, x.id]));
  const flavors = f.elements.flavors.value.split('\n').map(x => x.trim()).filter(Boolean).map(n => ({ id: known.get(n) || slug(n), name: n }));
  const ids = new Set(allItems().map(x => x.it.id));
  let id = old.id;
  if (!id) { id = slug(name) || 'item'; while (ids.has(id)) id += '-2'; }
  const item = { ...old, id, name, sub: f.elements.sub.value.trim(), desc: f.elements.desc.value.trim(), sizes };
  if (item.photo) item.photo.alt = item.photo.alt && item.photo.alt !== 'A photo of this item' ? item.photo.alt : name;
  if (flavors.length) item.flavors = flavors; else delete item.flavors;
  if (ii >= 0) S.content.menu[gi].items[ii] = item; else S.content.menu[gi].items.push(item);
  queue('content', 200);
  closePanel();
  renderMenu();
  toast(ii >= 0 ? `${name} updated in your draft.` : `${name} added to your draft.`);
});

/* ---------- Words ---------- */
function renderWords() {
  const groups = [...new Set(COPY_FIELDS.map(f => f.group))];
  const field = f => {
    const v = S.content.copy[f.key] ?? '';
    const rows = f.type === 'long' ? Math.max(8, Math.ceil(v.length / 70) + 2) : Math.max(2, Math.ceil(v.length / 80) + 1);
    return `<div class="ow-field">
      <label class="ow-label" for="w-${f.key}">${esc(f.label)}</label>
      ${f.hint ? `<p class="ow-hint">${esc(f.hint)}</p>` : ''}
      ${f.type === 'line'
        ? `<input class="ow-input" id="w-${f.key}" data-copy-key="${f.key}" type="text" value="${esc(v)}">`
        : `<textarea class="ow-input" id="w-${f.key}" data-copy-key="${f.key}" rows="${rows}">${esc(v)}</textarea>`}
    </div>`;
  };
  V('words').innerHTML = `
  <header class="ow-head">
    <div><h1>Words</h1><p class="ow-lede">All the text on the website. Type and it saves to your draft by itself. Press Preview changes to see it in place, then Publish.</p></div>
  </header>
  <div class="ow-words">
    <nav class="ow-toc" aria-label="Parts of the website">
      ${groups.map((g, i) => `<a href="#wg-${i}">${esc(g)}</a>`).join('')}
      <p class="ow-note">Item names and descriptions are in the <button type="button" class="ow-link" data-go="menu">Menu</button> tab. The hours note is in <button type="button" class="ow-link" data-go="hours">Hours and markets</button>.</p>
    </nav>
    <div class="ow-words-body">
      ${groups.map((g, i) => `<section class="ow-card" id="wg-${i}"><h2>${esc(g)}</h2>${COPY_FIELDS.filter(f => f.group === g).map(field).join('')}</section>`).join('')}
    </div>
  </div>`;
}

V('words').addEventListener('input', e => {
  const key = e.target.dataset.copyKey;
  if (!key) return;
  S.content.copy[key] = e.target.value;
  queue('content');
});

/* ---------- Photos ---------- */
async function shrink(file) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error("That photo type didn't open. Try a JPG or PNG, or take a screenshot of it."); }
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

function renderPhotos() {
  const p = S.content.photos;
  const items = allItems();
  const withPhoto = items.filter(x => x.it.photo).length;
  V('photos').innerHTML = `
  <header class="ow-head">
    <div><h1>Photos</h1><p class="ow-lede">Real photos from the bakery. Phone photos are fine, they get resized before upload. Changes wait in your draft until you publish.</p></div>
  </header>
  <nav class="ow-jump" aria-label="Photo groups">
    <a href="#ph-home">Story and trailer<span>${PHOTO_SLOTS.length}</span></a>
    <a href="#ph-gallery">Food gallery<span>${p.goods.length}</span></a>
    <a href="#ph-items">Menu items<span>${withPhoto}</span></a>
  </nav>

  <section class="ow-card" id="ph-home">
    <header class="ow-card-head"><div><h2>Story and trailer</h2><p class="ow-note">The two photos beside the story, and the trailer photo at the bottom of every page.</p></div></header>
    <div class="ow-slots">
      ${PHOTO_SLOTS.map(s => {
        const ph = p[s.key];
        return `<div class="ow-slot" data-slot="${s.key}">
          <div class="ow-slot-img"><img src="${esc(ph.src)}" alt=""></div>
          <div class="ow-slot-body">
            <div class="ow-slot-top"><strong>${esc(s.label)}</strong><label class="ow-btn quiet small file">Replace${fileInput('data-slot-file')}</label></div>
            <label class="ow-label" for="sc-${s.key}">Caption <span>handwritten under the photo</span></label>
            <input class="ow-input" id="sc-${s.key}" data-slot-field="caption" value="${esc(ph.caption || '')}">
            <details class="ow-alt"><summary>Description for screen readers</summary><input class="ow-input" data-slot-field="alt" value="${esc(ph.alt || '')}" aria-label="Description for screen readers"></details>
          </div>
        </div>`;
      }).join('')}
    </div>
  </section>

  <section class="ow-card" id="ph-gallery">
    <header class="ow-card-head">
      <div><h2>Food gallery</h2><p class="ow-note">Shows next to the markets on the home page, in this order. Up to ${MAX_GOODS}.</p></div>
      ${p.goods.length < MAX_GOODS ? `<label class="ow-btn primary file">Add photos${fileInput('data-gallery-add', true)}</label>` : ''}
    </header>
    <div class="ow-gallery">
      ${p.goods.map((g, i) => `<figure class="ow-gtile" data-g="${i}">
        <div class="ow-gimg"><img src="${esc(g.src)}" alt=""><span class="ow-gnum">${i + 1}</span></div>
        <input class="ow-input small" data-g-caption value="${esc(g.caption || '')}" placeholder="Caption, like Scones" aria-label="Caption for photo ${i + 1}">
        <div class="ow-gtools">
          <span class="ow-move">
            <button type="button" class="ow-icon" data-g-move="-1" aria-label="Move photo ${i + 1} earlier" ${i === 0 ? 'disabled' : ''}>\u2190</button>
            <button type="button" class="ow-icon" data-g-move="1" aria-label="Move photo ${i + 1} later" ${i === p.goods.length - 1 ? 'disabled' : ''}>\u2192</button>
          </span>
          <label class="ow-link file">Replace${fileInput('data-g-file')}</label>
          <button type="button" class="ow-link danger" data-g-del>Remove</button>
        </div>
      </figure>`).join('')}
      ${p.goods.length < MAX_GOODS ? `<label class="ow-gadd file"><span>Add a photo</span><small>JPG or PNG</small>${fileInput('data-gallery-add', true)}</label>` : ''}
    </div>
  </section>

  <section class="ow-card" id="ph-items">
    <header class="ow-card-head"><div><h2>Menu item photos</h2><p class="ow-note">A small snapshot next to the item on the menu. ${withPhoto} of ${items.length} items have one.</p></div></header>
    <div class="ow-iphotos">
      ${items.map(({ it, gi, ii, group }) => `<div class="ow-iprow" data-item="${gi}.${ii}">
        <div class="ow-thumb${it.photo ? '' : ' empty'}">${it.photo ? `<img src="${esc(it.photo.src)}" alt="">` : '<span>None</span>'}</div>
        <div><strong>${esc(it.name)}</strong><small>${esc(group)}</small></div>
        <span class="ow-iptools">
          ${it.photo ? '<button type="button" class="ow-link danger" data-item-photo-del>Remove</button>' : ''}
          <label class="ow-btn quiet small file">${it.photo ? 'Replace' : 'Add photo'}${fileInput('data-item-file')}</label>
        </span>
      </div>`).join('')}
    </div>
  </section>`;
}

V('photos').addEventListener('input', e => {
  const slot = e.target.closest('[data-slot]');
  if (slot && e.target.dataset.slotField) {
    S.content.photos[slot.dataset.slot][e.target.dataset.slotField] = e.target.value;
    return queue('content');
  }
  const tile = e.target.closest('[data-g]');
  if (tile && e.target.matches('[data-g-caption]')) {
    const g = S.content.photos.goods[Number(tile.dataset.g)];
    g.caption = e.target.value;
    if (e.target.value.trim()) g.alt = e.target.value.trim();
    queue('content');
  }
});

V('photos').addEventListener('change', async e => {
  const input = e.target;
  if (input.type !== 'file' || !input.files.length) return;
  const files = [...input.files];
  input.value = '';
  const busy = input.closest('.ow-slot, .ow-gtile, .ow-iprow, .ow-card');
  busy.classList.add('is-busy');
  try {
    if (input.matches('[data-slot-file]')) {
      const key = input.closest('[data-slot]').dataset.slot;
      S.content.photos[key].src = await upload(files[0]);
    } else if (input.matches('[data-g-file]')) {
      S.content.photos.goods[Number(input.closest('[data-g]').dataset.g)].src = await upload(files[0]);
    } else if (input.matches('[data-gallery-add]')) {
      const room = MAX_GOODS - S.content.photos.goods.length;
      for (const f of files.slice(0, room)) S.content.photos.goods.push({ src: await upload(f), caption: '', alt: 'A photo from the bakery' });
      if (files.length > room) toast(`Only ${room} more fit. The gallery holds ${MAX_GOODS}.`, true);
    } else if (input.matches('[data-item-file]')) {
      const [gi, ii] = input.closest('[data-item]').dataset.item.split('.').map(Number);
      const it = S.content.menu[gi].items[ii];
      it.photo = { src: await upload(files[0]), alt: it.name };
    }
    queue('content', 200);
    renderPhotos();
    toast('Photo added to your draft.');
  } catch (err) {
    toast(err.message, true);
    busy.classList.remove('is-busy');
  }
});

V('photos').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const tile = b.closest('[data-g]');
  if (tile) {
    const i = Number(tile.dataset.g);
    const goods = S.content.photos.goods;
    if (b.matches('[data-g-move]')) {
      const j = i + Number(b.dataset.gMove);
      [goods[i], goods[j]] = [goods[j], goods[i]];
      queue('content'); renderPhotos();
      $(`[data-g="${j}"] [data-g-move="${b.dataset.gMove}"]`, V('photos'))?.focus();
      return;
    }
    if (b.matches('[data-g-del]')) {
      if (!(await ask({ title: 'Remove this photo from the gallery?', text: 'It comes off the website once you publish.', ok: 'Remove photo', danger: true }))) return;
      goods.splice(i, 1); queue('content'); return renderPhotos();
    }
  }
  if (b.matches('[data-item-photo-del]')) {
    const [gi, ii] = b.closest('[data-item]').dataset.item.split('.').map(Number);
    delete S.content.menu[gi].items[ii].photo;
    queue('content'); renderPhotos();
  }
});

/* ---------- Hours and markets ---------- */
const dayOptions = sel => WEEK.map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${DAY_NAMES[k]}</option>`).join('');

function marketCard(m, i) {
  return `<div class="ow-market" data-m="${i}">
    <div class="ow-mk-top">
      <input class="ow-inline title small" data-mf="name" value="${esc(m.name)}" placeholder="Market name" aria-label="Market name">
      <button type="button" class="ow-link danger" data-m-del>Remove</button>
    </div>
    <div class="ow-mk-grid">
      <label class="ow-label">Day<select class="ow-input" data-mf="day">${dayOptions(m.day)}</select></label>
      <label class="ow-label">From<input class="ow-input" type="time" data-mf="from" value="${esc(m.from)}"></label>
      <label class="ow-label">To<input class="ow-input" type="time" data-mf="to" value="${esc(m.to)}"></label>
      <label class="ow-label wide">Spot at the market<input class="ow-input" data-mf="place" value="${esc(m.place)}" placeholder="Like Historic Train Station"></label>
      <label class="ow-label wide">Address<input class="ow-input" data-mf="address" value="${esc(m.address)}"></label>
      <label class="ow-label full">Note for customers<input class="ow-input" data-mf="note" value="${esc(m.note)}" placeholder="Like Closed on Thanksgiving weekend"></label>
    </div>
    <label class="ow-check"><input type="checkbox" data-mf="confirmed"${m.confirmed ? ' checked' : ''}><span>Details confirmed with the market<small>Hides the red "to confirm" note on the website.</small></span></label>
  </div>`;
}

function renderHours() {
  const h = S.hours;
  V('hours').innerHTML = `
  <header class="ow-head">
    <div><h1>Hours and markets</h1><p class="ow-lede">When customers can pick up, and where to find you on weekends. Changes wait in your draft until you publish.</p></div>
  </header>
  <div class="ow-split even">
    <section class="ow-card">
      <header class="ow-card-head"><div><h2>Kitchen pickup</h2><p class="ow-note">${esc(h.kitchen.address)}. Customers can only choose days that are on.</p></div></header>
      <div class="ow-week">
        ${WEEK.map(d => `<div class="ow-wrow${h.kitchen.days[d].open ? '' : ' off'}" data-day="${d}">
          <strong>${DAY_NAMES[d]}</strong>
          ${switchHTML(h.kitchen.days[d].open, 'data-hd="open"', `Open on ${DAY_NAMES[d]}`)}
          <span class="ow-times">
            <input class="ow-input" type="time" data-hd="from" value="${esc(h.kitchen.days[d].from)}" aria-label="${DAY_NAMES[d]} opens">
            <span>to</span>
            <input class="ow-input" type="time" data-hd="to" value="${esc(h.kitchen.days[d].to)}" aria-label="${DAY_NAMES[d]} closes">
          </span>
          <span class="ow-closed">Closed</span>
        </div>`).join('')}
      </div>
    </section>
    <section class="ow-card">
      <header class="ow-card-head"><div><h2>Note for customers</h2><p class="ow-note">Shows with today's hours on the home page and on the hours page. Leave it empty to hide it.</p></div></header>
      <textarea class="ow-input" data-notice rows="4" maxlength="240" placeholder="Like Closed December 24 to 26. Back on the 27th.">${esc(h.notice || '')}</textarea>
      <p class="ow-note ow-counter" data-notice-count>${(h.notice || '').length} of 240 letters</p>
    </section>
  </div>
  <section class="ow-card" id="markets">
    <header class="ow-card-head">
      <div><h2>Farmers markets</h2><p class="ow-note">Customers can also pick up their order at the market.</p></div>
      ${h.markets.length < 8 ? '<button type="button" class="ow-btn quiet" data-add-market>Add a market</button>' : ''}
    </header>
    <div class="ow-markets">${h.markets.length ? h.markets.map(marketCard).join('') : '<p class="ow-note">No markets right now.</p>'}</div>
  </section>`;
}

function onHoursEdit(e) {
  const t = e.target;
  const row = t.closest('[data-day]');
  if (row && t.dataset.hd) {
    const d = S.hours.kitchen.days[row.dataset.day];
    d[t.dataset.hd] = t.dataset.hd === 'open' ? t.checked : t.value;
    if (t.dataset.hd === 'open') row.classList.toggle('off', !t.checked);
    return queue('hours');
  }
  if (t.matches('[data-notice]')) {
    S.hours.notice = t.value;
    $('[data-notice-count]').textContent = `${t.value.length} of 240 letters`;
    return queue('hours');
  }
  const card = t.closest('[data-m]');
  if (card && t.dataset.mf) {
    const m = S.hours.markets[Number(card.dataset.m)];
    m[t.dataset.mf] = t.type === 'checkbox' ? t.checked : t.value;
    queue('hours');
  }
}
V('hours').addEventListener('input', onHoursEdit);
V('hours').addEventListener('change', e => { if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT') onHoursEdit(e); });

V('hours').addEventListener('click', async e => {
  if (e.target.closest('[data-add-market]')) {
    S.hours.markets.push({ id: '', name: '', day: 'sat', from: '09:00', to: '13:00', place: '', address: '', note: '', confirmed: false });
    renderHours();
    const cards = $$('[data-m]', V('hours'));
    const input = cards[cards.length - 1].querySelector('[data-mf="name"]');
    input.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input.focus();
    return;
  }
  const rm = e.target.closest('[data-m-del]');
  if (rm) {
    const i = Number(rm.closest('[data-m]').dataset.m);
    const name = S.hours.markets[i].name || 'this market';
    if (!(await ask({ title: `Remove ${name}?`, text: 'It comes off the website once you publish.', ok: 'Remove market', danger: true }))) return;
    S.hours.markets.splice(i, 1);
    queue('hours');
    renderHours();
  }
});

/* ---------- Sign in ---------- */
async function loadAll() {
  const [draftC, liveC, draftH, liveH] = await Promise.all([
    api('/api/content?draft=1'),
    fetch('/api/content', { cache: 'no-store' }).then(r => r.json()),
    api('/api/hours?draft=1'),
    fetch('/api/hours', { cache: 'no-store' }).then(r => r.json()),
    loadOrders()
  ]);
  S.content = upgradeContent(draftC.content || draftC);
  S.live = upgradeContent(liveC);
  S.hours = draftH.hours || draftH;
  S.liveHours = liveH;
  S.status = draftC.status || { any: false };
}

let pollTimer = null;
async function openDashboard() {
  await loadAll();
  $('[data-login-wrap]').hidden = true;
  $('[data-dash]').hidden = false;
  let start = 'today';
  try { start = sessionStorage.getItem('gv-dash-view') || 'today'; } catch {}
  show(start);
  renderChrome();
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (document.hidden) return;
    await loadOrders(true);
    if (S.view === 'today' || S.view === 'orders') rerenderOrderViews(); else renderChrome();
  }, 45000);
}

const loginForm = $('[data-login]');
loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('[data-login-err]');
  const btn = $('button', loginForm);
  err.textContent = '';
  btn.disabled = true;
  btn.textContent = 'Signing in\u2026';
  try {
    const pw = $('#pw').value;
    const r = await fetch('/api/owner-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    if (!r.ok) { err.textContent = 'That password did not work.'; return; }
    password = pw;
    store.set(pw);
    await openDashboard();
  } catch {
    err.textContent = 'Could not reach the website. Try again.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign in';
  }
});

if (password) {
  const wrap = $('[data-login-wrap]');
  wrap.classList.add('is-auto');
  const showForm = () => wrap.classList.remove('is-auto');
  fetch('/api/owner-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
    .then(r => (r.ok ? openDashboard() : (store.clear(), (password = ''), showForm())))
    .catch(showForm);
}
