// Owner dashboard: today, orders, menu, hours and markets, words, photos.
import { DAY_NAMES, COPY_FIELDS, PHOTO_SLOTS, DEFAULT_PHOTOS, TZ, slug, money, todayYMD, addDays, prettyDate, dayKey, fmtRange } from './core.js';
import { loadHours } from './site.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const KEY = 'gv-owner';
const STATUS = { new: 'New', ready: 'Ready', 'picked-up': 'Picked up', cancelled: 'Cancelled' };

let password = sessionStorage.getItem(KEY) || '';
let hours = null;
let content = null;
let orders = [];
let view = 'today';
let ordersTab = 'upcoming';
let menuDirty = false;
let pollTimer = null;

const $ = s => document.querySelector(s);
const app = $('[data-owner]');
const loginWrap = $('[data-login-wrap]');
const loginForm = $('[data-login]');
const dash = $('[data-dash]');
const V = name => $(`[data-v="${name}"]`);
const hoursForm = $('[data-editor]');
const wordsForm = $('[data-words-editor]');
const photosForm = $('[data-photos-editor]');
const panel = $('[data-panel]');
const shade = $('[data-panel-shade]');

/* ---------- Helpers ---------- */
async function api(url, body) {
  const opts = body === undefined
    ? { headers: { 'x-owner-password': password }, cache: 'no-store' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-owner-password': password }, body: JSON.stringify(body) };
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) { sessionStorage.removeItem(KEY); location.reload(); throw new Error('signed out'); }
  if (!r.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

let toastTimer = null;
function toast(msg, bad = false) {
  const t = $('[data-toast]');
  t.textContent = msg;
  t.classList.toggle('bad', bad);
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

const orderTotal = o => (typeof o.total === 'number' ? o.total : (o.items || []).reduce((s, i) => s + (i.total || 0), 0));
const itemLine = i => `${i.qty} \u00d7 ${esc(i.name)}${i.size ? ` <span class="muted">(${esc(i.size.toLowerCase())})</span>` : ''}`;
const shortDate = d => prettyDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
const longDate = d => prettyDate(d, { weekday: 'long', month: 'long', day: 'numeric' });
const dayLabel = d => d === todayYMD() ? `Today, ${prettyDate(d, { month: 'short', day: 'numeric' })}` : d === addDays(todayYMD(), 1) ? `Tomorrow, ${prettyDate(d, { month: 'short', day: 'numeric' })}` : longDate(d);
const greeting = () => {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
const switchHTML = (on, attrs, label) => `<label class="switch"><input type="checkbox" ${on ? 'checked' : ''} ${attrs} aria-label="${esc(label)}"><span aria-hidden="true"></span></label>`;

/* ---------- Navigation ---------- */
async function show(name) {
  if (view === 'menu' && name !== 'menu' && menuDirty) {
    if (!confirm('You have menu changes that are not saved. Leave them?')) return;
    menuDirty = false;
    await reloadContent();
  }
  view = name;
  try { sessionStorage.setItem('gv-dash-view', name); } catch {}
  document.querySelectorAll('[data-view]').forEach(b => { if (b.dataset.view === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  document.querySelectorAll('[data-v]').forEach(s => { s.hidden = s.dataset.v !== name; });
  if (name === 'today') renderToday();
  if (name === 'orders') renderOrders();
  if (name === 'menu') renderMenu();
  window.scrollTo(0, 0);
}

dash.addEventListener('click', e => {
  const nav = e.target.closest('[data-view], [data-go]');
  if (nav) { show(nav.dataset.view || nav.dataset.go); return; }
  if (e.target.closest('[data-signout]')) { sessionStorage.removeItem(KEY); location.reload(); }
});

window.addEventListener('beforeunload', e => { if (menuDirty) { e.preventDefault(); e.returnValue = ''; } });

/* ---------- Orders data ---------- */
function updateBadge() {
  const fresh = orders.filter(o => o.status === 'new' && o.pickup.date >= todayYMD()).length;
  const badge = $('[data-new-count]');
  badge.hidden = !fresh;
  badge.textContent = fresh;
}

async function loadOrders() {
  try {
    orders = (await api('/api/orders')).orders || [];
  } catch (err) {
    if (err.message !== 'signed out') toast(err.message, true);
  }
  updateBadge();
}

function rerenderOrderViews() {
  if (view === 'today') renderToday();
  if (view === 'orders') renderOrders();
  updateBadge();
}

async function setStatus(id, status) {
  const o = orders.find(x => x.id === id);
  if (!o) return;
  const before = o.status;
  o.status = status;
  rerenderOrderViews();
  try {
    await api('/api/orders', { id, status });
    toast(`${id} is ${STATUS[status].toLowerCase()}.`);
  } catch (err) {
    o.status = before;
    rerenderOrderViews();
    if (err.message !== 'signed out') toast(err.message, true);
  }
}

dash.addEventListener('click', e => {
  const b = e.target.closest('[data-status]');
  if (!b) return;
  if (b.dataset.status === 'cancelled' && !confirm(`Cancel order ${b.dataset.id}? Remember to let the customer know.`)) return;
  setStatus(b.dataset.id, b.dataset.status);
});

function actionsFor(o) {
  const btn = (status, label, cls = '') => `<button type="button" class="o-btn ${cls}" data-status="${status}" data-id="${esc(o.id)}">${label}</button>`;
  if (o.status === 'new') return btn('cancelled', 'Cancel', 'quiet') + btn('ready', 'Mark ready', 'primary');
  if (o.status === 'ready') return btn('new', 'Not ready yet', 'quiet') + btn('picked-up', 'Picked up', 'primary');
  if (o.status === 'picked-up') return btn('ready', 'Undo', 'quiet');
  return btn('new', 'Restore order', 'quiet');
}

function orderCard(o) {
  const phone = String(o.customer.phone || '');
  return `<article class="o-card s-${esc(o.status)}">
    <header class="o-top">
      <span class="o-name">${esc(o.customer.name)}</span>
      <span class="o-status">${STATUS[o.status] || 'New'}</span>
    </header>
    <p class="o-meta"><span class="o-code">${esc(o.id)}</span> <span aria-hidden="true">\u00b7</span> <a href="tel:${esc(phone.replace(/[^\d+]/g, ''))}">${esc(phone)}</a></p>
    <p class="o-meta">${esc(o.pickup.place)}${o.pickup.window ? `, ${esc(o.pickup.window)}` : ''}</p>
    <ul class="o-items">${(o.items || []).map(i => `<li>${itemLine(i)}</li>`).join('')}</ul>
    ${o.notes ? `<p class="o-notes">\u201c${esc(o.notes)}\u201d</p>` : ''}
    <footer class="o-foot"><strong>${money(orderTotal(o))}</strong><span class="o-actions">${actionsFor(o)}</span></footer>
  </article>`;
}

function makeList(list) {
  const counts = new Map();
  for (const o of list) for (const i of o.items || []) {
    const k = `${i.name}${i.size ? ` (${i.size.toLowerCase()})` : ''}`;
    counts.set(k, (counts.get(k) || 0) + i.qty);
  }
  if (!counts.size) return '<p class="muted small">Nothing to make yet.</p>';
  return `<ul class="make-list">${[...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => `<li><span class="make-n">${n}</span><span>${esc(k)}</span></li>`).join('')}</ul>`;
}

/* ---------- Today ---------- */
function todayStatus() {
  const d = todayYMD();
  const k = hours.kitchen.days[dayKey(d)];
  const markets = hours.markets.filter(m => m.day === dayKey(d));
  const lines = [];
  if (k && k.open) lines.push(`Kitchen pickup, ${fmtRange(k.from, k.to)}`);
  for (const m of markets) lines.push(`${esc(m.name)}, ${fmtRange(m.from, m.to)}`);
  return lines.length ? lines.join('<br>') : 'Closed today';
}

function renderToday() {
  const today = todayYMD();
  const live = orders.filter(o => o.status !== 'cancelled' && o.pickup.date >= today);
  const dates = [...new Set(live.map(o => o.pickup.date))].sort();
  const next = dates[0];
  const nextOrders = next ? live.filter(o => o.pickup.date === next) : [];
  const toReady = live.filter(o => o.status === 'new').length;
  const upcomingTotal = live.reduce((s, o) => s + orderTotal(o), 0);
  const items = content.menu.flatMap((g, gi) => g.items.map((it, ii) => ({ it, gi, ii })));

  V('today').innerHTML = `
  <header class="dash-head">
    <div>
      <p class="dash-date">${esc(longDate(today))}</p>
      <h1>${greeting()}, Nathaniel.</h1>
      <p>${live.length ? `${live.length} upcoming ${live.length === 1 ? 'order' : 'orders'}${toReady ? `, ${toReady} still to get ready` : ''}. ${money(upcomingTotal)} to collect at pickup.` : 'No upcoming orders yet. New ones show up here as soon as they come in.'}</p>
    </div>
    <button type="button" class="btn small ghost" data-refresh>Refresh</button>
  </header>

  <div class="today-grid">
    <section class="card today-next">
      <header class="card-head">
        <h2>${next ? `Next pickups: ${esc(dayLabel(next))}` : 'Next pickups'}</h2>
        ${live.length ? '<button type="button" class="link-btn" data-go="orders">All orders</button>' : ''}
      </header>
      ${nextOrders.length ? `<div class="o-list">${nextOrders.map(orderCard).join('')}</div>` : '<p class="empty">When someone orders on the website, it shows up here with their name, phone, pickup spot and what they want.</p>'}
    </section>

    <div class="today-side">
      <section class="card">
        <header class="card-head"><h2>Open today</h2><button type="button" class="link-btn" data-go="hours">Change</button></header>
        <p class="today-open">${todayStatus()}</p>
        ${hours.notice ? `<p class="muted small">Note on the website: ${esc(hours.notice)}</p>` : ''}
      </section>
      ${next ? `<section class="card">
        <header class="card-head"><h2>To make for ${esc(shortDate(next))}</h2></header>
        ${makeList(nextOrders)}
      </section>` : ''}
      <section class="card">
        <header class="card-head"><h2>Sold out?</h2><button type="button" class="link-btn" data-go="menu">Edit menu</button></header>
        <p class="muted small">Switch something off and it comes off the website right away.</p>
        <ul class="soldout">
          ${items.map(({ it, gi, ii }) => `<li class="${it.hidden ? 'off' : ''}"><span>${esc(it.name)}</span>${switchHTML(!it.hidden, `data-quick="${gi}.${ii}"`, `${it.name} on the menu`)}</li>`).join('')}
        </ul>
      </section>
    </div>
  </div>`;
}

V('today').addEventListener('change', async e => {
  const q = e.target.closest('[data-quick]');
  if (!q) return;
  const [gi, ii] = q.dataset.quick.split('.').map(Number);
  const item = content.menu[gi].items[ii];
  item.hidden = !q.checked;
  q.closest('li').classList.toggle('off', item.hidden);
  try {
    content = await api('/api/content', content);
    toast(item.hidden ? `${item.name} is off the website for now.` : `${item.name} is back on the website.`);
  } catch (err) {
    item.hidden = !item.hidden;
    q.checked = !item.hidden;
    q.closest('li').classList.toggle('off', item.hidden);
    if (err.message !== 'signed out') toast(err.message, true);
  }
});

V('today').addEventListener('click', async e => {
  if (!e.target.closest('[data-refresh]')) return;
  await loadOrders();
  renderToday();
  toast('Up to date.');
});

/* ---------- Orders ---------- */
function renderOrders() {
  const today = todayYMD();
  const list = orders.filter(o => (ordersTab === 'upcoming' ? o.pickup.date >= today : o.pickup.date < today));
  const dates = [...new Set(list.map(o => o.pickup.date))].sort();
  if (ordersTab === 'past') dates.reverse();
  V('orders').innerHTML = `
  <header class="dash-head">
    <div><h1>Orders</h1><p>Mark an order ready when it's packed, and picked up when it's collected. Customers pay at pickup.</p></div>
    <button type="button" class="btn small ghost" data-refresh-orders>Refresh</button>
  </header>
  <div class="seg" role="tablist" aria-label="Which orders">
    <button type="button" role="tab" data-otab="upcoming" aria-selected="${ordersTab === 'upcoming'}">Upcoming</button>
    <button type="button" role="tab" data-otab="past" aria-selected="${ordersTab === 'past'}">Past 30 days</button>
  </div>
  ${dates.length ? dates.map(d => {
    const day = list.filter(o => o.pickup.date === d);
    const live = day.filter(o => o.status !== 'cancelled');
    return `<section class="o-day">
      <header class="o-day-head">
        <h2>${esc(dayLabel(d))}</h2>
        <p class="muted">${live.length} ${live.length === 1 ? 'order' : 'orders'} \u00b7 ${money(live.reduce((s, o) => s + orderTotal(o), 0))}</p>
      </header>
      <div class="o-day-grid">
        <div class="o-list">${day.map(orderCard).join('')}</div>
        <aside class="card make-card"><h3>To make</h3>${makeList(live)}</aside>
      </div>
    </section>`;
  }).join('') : `<p class="empty card">${ordersTab === 'upcoming' ? 'No upcoming orders yet.' : 'No orders in the last 30 days.'}</p>`}`;
}

V('orders').addEventListener('click', async e => {
  const t = e.target.closest('[data-otab]');
  if (t) { ordersTab = t.dataset.otab; renderOrders(); return; }
  if (e.target.closest('[data-refresh-orders]')) { await loadOrders(); renderOrders(); toast('Up to date.'); }
});

/* ---------- Menu ---------- */
function renderMenu() {
  V('menu').innerHTML = `
  <header class="dash-head">
    <div><h1>Menu</h1><p>Change prices right in the list. Use Edit for names, descriptions, sizes and flavors. Switch something off when it's sold out.</p></div>
    <button type="button" class="btn small ghost" data-add-section>Add a section</button>
  </header>
  ${content.menu.map((g, gi) => `<section class="card m-sec" data-gi="${gi}">
    <header class="m-sec-head">
      <div class="m-sec-fields">
        <input class="m-sec-name" type="text" value="${esc(g.group)}" data-sec="group" aria-label="Section name">
        <input class="m-sec-note" type="text" value="${esc(g.blurb || '')}" data-sec="blurb" placeholder="Note under the section name (optional)" aria-label="Note under the section name">
      </div>
      <span class="m-sec-tools">
        <button type="button" class="icon-btn" data-sec-move="-1" aria-label="Move ${esc(g.group)} up" ${gi === 0 ? 'disabled' : ''}>\u2191</button>
        <button type="button" class="icon-btn" data-sec-move="1" aria-label="Move ${esc(g.group)} down" ${gi === content.menu.length - 1 ? 'disabled' : ''}>\u2193</button>
        <button type="button" class="link-btn danger" data-sec-del>Remove</button>
      </span>
    </header>
    <div class="m-rows">
      <div class="m-row m-row-head" aria-hidden="true"><span>Item</span><span>Price</span><span>On menu</span><span></span></div>
      ${g.items.map((it, ii) => `<div class="m-row${it.hidden ? ' off' : ''}" data-ii="${ii}">
        <div class="m-item">
          <strong>${esc(it.name)}</strong>${it.sub ? ` <i>${esc(it.sub)}</i>` : ''}
          <small>${it.flavors ? `${it.flavors.length} ${it.id === 'empanadas' ? 'fillings' : 'flavors'}` : esc(it.desc || '')}</small>
        </div>
        <div class="m-prices">${it.sizes.map((z, zi) => `<label class="m-price">${it.sizes.length > 1 ? `<span>${esc(z.label)}</span>` : ''}<b>$</b><input type="number" min="0" step="0.25" inputmode="decimal" value="${esc(z.price)}" data-price="${zi}" aria-label="${esc(it.name)} ${esc(z.label)} price"></label>`).join('')}</div>
        <div class="m-on">${switchHTML(!it.hidden, 'data-onmenu', `${it.name} on the menu`)}</div>
        <div class="m-tools">
          <button type="button" class="o-btn quiet" data-edit>Edit</button>
          <button type="button" class="icon-btn" data-move="-1" aria-label="Move ${esc(it.name)} up" ${ii === 0 ? 'disabled' : ''}>\u2191</button>
          <button type="button" class="icon-btn" data-move="1" aria-label="Move ${esc(it.name)} down" ${ii === g.items.length - 1 ? 'disabled' : ''}>\u2193</button>
        </div>
      </div>`).join('')}
    </div>
    <button type="button" class="link-btn m-add" data-add-item>+ Add an item to ${esc(g.group)}</button>
  </section>`).join('')}
  <div class="m-savebar${menuDirty ? ' show' : ''}" data-savebar>
    <span>You have changes that aren't on the website yet.</span>
    <span class="m-savebar-btns"><button type="button" class="link-btn light" data-discard>Discard</button><button type="button" class="btn small light" data-save-menu>Save menu</button></span>
  </div>`;
}

function markDirty() {
  menuDirty = true;
  const bar = V('menu').querySelector('[data-savebar]');
  if (bar) bar.classList.add('show');
}

V('menu').addEventListener('input', e => {
  const sec = e.target.closest('[data-gi]');
  if (!sec) return;
  const g = content.menu[Number(sec.dataset.gi)];
  if (e.target.dataset.sec) { g[e.target.dataset.sec] = e.target.value; markDirty(); return; }
  const row = e.target.closest('[data-ii]');
  if (row && e.target.dataset.price !== undefined) {
    g.items[Number(row.dataset.ii)].sizes[Number(e.target.dataset.price)].price = e.target.value;
    markDirty();
  }
});

V('menu').addEventListener('change', e => {
  if (!e.target.matches('[data-onmenu]')) return;
  const sec = e.target.closest('[data-gi]');
  const row = e.target.closest('[data-ii]');
  const it = content.menu[Number(sec.dataset.gi)].items[Number(row.dataset.ii)];
  it.hidden = !e.target.checked;
  row.classList.toggle('off', it.hidden);
  markDirty();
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
  if (b.matches('[data-move]')) { swap(content.menu[gi].items, ii, ii + Number(b.dataset.move)); markDirty(); return renderMenu(); }
  if (b.matches('[data-sec-move]')) { swap(content.menu, gi, gi + Number(b.dataset.secMove)); markDirty(); return renderMenu(); }
  if (b.matches('[data-sec-del]')) {
    if (!confirm(`Remove the whole ${content.menu[gi].group} section and everything in it?`)) return;
    content.menu.splice(gi, 1); markDirty(); return renderMenu();
  }
  if (b.matches('[data-add-section]')) {
    content.menu.push({ group: 'New section', blurb: '', items: [] });
    markDirty(); renderMenu();
    const all = V('menu').querySelectorAll('[data-gi]');
    const input = all[all.length - 1].querySelector('.m-sec-name');
    input.scrollIntoView({ block: 'center' }); input.focus(); input.select();
    return;
  }
  if (b.matches('[data-discard]')) {
    if (!confirm('Throw away the changes you have not saved?')) return;
    menuDirty = false; await reloadContent(); return renderMenu();
  }
  if (b.matches('[data-save-menu]')) return saveMenu(b);
});

async function saveMenu(btn) {
  for (const g of content.menu) {
    if (!String(g.group).trim()) return toast('Every section needs a name.', true);
    for (const it of g.items) {
      if (it.sizes.some(z => z.price === '' || Number.isNaN(Number(z.price)) || Number(z.price) < 0)) return toast(`${it.name} needs a price.`, true);
    }
  }
  if (!content.menu.some(g => g.items.length)) return toast('The menu needs at least one item.', true);
  btn.disabled = true;
  try {
    content = await api('/api/content', content);
    menuDirty = false;
    renderMenu();
    toast("Menu saved. It's on the website now.");
  } catch (err) {
    if (err.message !== 'signed out') toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function reloadContent() {
  content = await fetch('/api/content', { cache: 'no-store' }).then(r => r.json());
  if (!content.photos || !content.photos.goods) content.photos = DEFAULT_PHOTOS;
}

/* Item edit panel */
let panelTarget = null;
const priceRow = (z = { label: '', price: '' }) => `<div class="p-price">
  <input type="text" name="label" value="${esc(z.label)}" placeholder="Each" aria-label="Size name">
  <span>$</span><input type="number" name="price" value="${esc(z.price)}" min="0" step="0.25" inputmode="decimal" aria-label="Price">
  <button type="button" class="icon-btn" data-del-price aria-label="Remove this size">\u00d7</button>
</div>`;

function openItemPanel(gi, ii) {
  panelTarget = { gi, ii };
  const isNew = ii < 0;
  const it = isNew ? { name: '', sub: '', desc: '', sizes: [{ label: 'Each', price: '' }] } : content.menu[gi].items[ii];
  panel.innerHTML = `<form class="panel-form" data-item-form novalidate>
    <header class="panel-head">
      <h2 id="panel-title">${isNew ? `New item in ${esc(content.menu[gi].group)}` : `Edit ${esc(it.name)}`}</h2>
      <button type="button" class="icon-btn big" data-close-panel aria-label="Close">\u00d7</button>
    </header>
    <div class="field"><label for="p-name">Name</label><input id="p-name" name="name" value="${esc(it.name)}" required></div>
    <div class="field"><label for="p-sub">Small note <span class="opt">(optional, shown in italics)</span></label><input id="p-sub" name="sub" value="${esc(it.sub || '')}" placeholder="Like Moqueca"></div>
    <div class="field"><label for="p-desc">Description <span class="opt">(optional)</span></label><textarea id="p-desc" name="desc" rows="2">${esc(it.desc || '')}</textarea></div>
    <div class="field"><span class="field-label">Prices</span><p class="field-hint">One price, or one per size (like Small and Large).</p>
      <div data-prices>${it.sizes.map(priceRow).join('')}</div>
      <button type="button" class="link-btn" data-add-price>+ Add a size</button>
    </div>
    <div class="field"><label for="p-flavors">Fillings or flavors <span class="opt">(one per line, leave empty if none)</span></label><textarea id="p-flavors" name="flavors" rows="${Math.max(3, (it.flavors || []).length + 1)}">${esc((it.flavors || []).map(f => f.name).join('\n'))}</textarea></div>
    <p class="err" data-panel-err></p>
    <footer class="panel-foot">
      ${isNew ? '<span></span>' : '<button type="button" class="link-btn danger" data-del-item>Remove from menu</button>'}
      <button type="submit" class="btn">${isNew ? 'Add item' : 'Done'}</button>
    </footer>
  </form>`;
  panel.hidden = false;
  shade.hidden = false;
  requestAnimationFrame(() => { panel.classList.add('open'); shade.classList.add('open'); });
  setTimeout(() => panel.querySelector('#p-name').focus(), 60);
}

function closePanel() {
  panel.classList.remove('open');
  shade.classList.remove('open');
  setTimeout(() => { panel.hidden = true; shade.hidden = true; panel.innerHTML = ''; }, 200);
}

shade.addEventListener('click', closePanel);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden) closePanel(); });

panel.addEventListener('click', e => {
  if (e.target.closest('[data-close-panel]')) return closePanel();
  if (e.target.closest('[data-add-price]')) {
    panel.querySelector('[data-prices]').insertAdjacentHTML('beforeend', priceRow());
    const rows = panel.querySelectorAll('.p-price');
    rows[rows.length - 1].querySelector('input').focus();
    return;
  }
  const del = e.target.closest('[data-del-price]');
  if (del) { if (panel.querySelectorAll('.p-price').length > 1) del.closest('.p-price').remove(); return; }
  if (e.target.closest('[data-del-item]')) {
    const { gi, ii } = panelTarget;
    if (!confirm(`Remove ${content.menu[gi].items[ii].name} from the menu?`)) return;
    content.menu[gi].items.splice(ii, 1);
    markDirty(); closePanel(); renderMenu();
  }
});

panel.addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  const err = panel.querySelector('[data-panel-err]');
  const name = f.elements.name.value.trim();
  const sizes = [...panel.querySelectorAll('.p-price')].map(r => ({ label: r.querySelector('[name="label"]').value.trim() || 'Each', price: r.querySelector('[name="price"]').value }));
  if (!name) { err.textContent = 'Give it a name.'; return; }
  if (sizes.some(z => z.price === '' || Number(z.price) < 0)) { err.textContent = 'Every size needs a price.'; return; }
  const { gi, ii } = panelTarget;
  const old = ii >= 0 ? content.menu[gi].items[ii] : {};
  const known = new Map((old.flavors || []).map(x => [x.name, x.id]));
  const flavors = f.elements.flavors.value.split('\n').map(x => x.trim()).filter(Boolean).map(n => ({ id: known.get(n) || slug(n), name: n }));
  const item = { ...old, id: old.id || slug(name), name, sub: f.elements.sub.value.trim(), desc: f.elements.desc.value.trim(), sizes };
  if (flavors.length) item.flavors = flavors; else delete item.flavors;
  if (ii >= 0) content.menu[gi].items[ii] = item; else content.menu[gi].items.push(item);
  markDirty();
  closePanel();
  renderMenu();
  toast('Changed. Press "Save menu" to put it on the website.');
});

/* ---------- Hours and markets ---------- */
const dayOptions = sel => WEEK.map(k => `<option value="${k}"${k === sel ? ' selected' : ''}>${DAY_NAMES[k]}</option>`).join('');

function marketBlock(m, i) {
  return `<div class="market-edit" data-market="${i}">
    <input type="hidden" name="id" value="${esc(m.id)}">
    <div class="row">
      <label>Market name<input type="text" name="name" value="${esc(m.name)}" required></label>
      <label>Day<select name="day">${dayOptions(m.day)}</select></label>
      <label>From<input type="time" name="from" value="${esc(m.from)}" required></label>
      <label>To<input type="time" name="to" value="${esc(m.to)}" required></label>
    </div>
    <div class="row two">
      <label>Spot at the market<input type="text" name="place" value="${esc(m.place)}" placeholder="For example, Historic Train Station"></label>
      <label>Address<input type="text" name="address" value="${esc(m.address)}"></label>
    </div>
    <label>Note for customers<input type="text" name="note" value="${esc(m.note)}" placeholder="For example, closed on Thanksgiving weekend"></label>
    <div class="row-actions">
      <label class="toggle"><input type="checkbox" name="confirmed"${m.confirmed ? ' checked' : ''}> Details confirmed (hides the "to confirm" note)</label>
      <button type="button" class="link-btn danger" data-remove="${i}">Remove this market</button>
    </div>
  </div>`;
}

function renderHours() {
  const k = hours.kitchen;
  hoursForm.innerHTML = `
  <section class="card">
    <h2>Kitchen pickup</h2>
    <p class="muted small">416 N Stonestreet Ave. Customers can only pick up on the days you switch on.</p>
    ${WEEK.map(d => `<div class="day-row${k.days[d].open ? '' : ' is-off'}" data-day="${d}">
      <strong>${DAY_NAMES[d]}</strong>
      ${switchHTML(k.days[d].open, 'name="open"', `Open on ${DAY_NAMES[d]}`)}
      <span class="times">
        <input type="time" name="from" value="${esc(k.days[d].from)}" aria-label="${DAY_NAMES[d]} opens">
        <span>to</span>
        <input type="time" name="to" value="${esc(k.days[d].to)}" aria-label="${DAY_NAMES[d]} closes">
      </span>
    </div>`).join('')}
  </section>
  <section class="card">
    <h2>Note on the website</h2>
    <p class="muted small">Optional. Shows with today's hours and on the hours page. Leave it empty to hide it.</p>
    <textarea name="notice" maxlength="240" rows="2" placeholder="For example, closed December 24 to 26. Back on the 27th.">${esc(hours.notice)}</textarea>
  </section>
  <section class="card">
    <h2>Farmers markets</h2>
    <div>${hours.markets.map(marketBlock).join('')}</div>
    <button type="button" class="link-btn" data-add-market>+ Add a market</button>
  </section>
  <div class="form-foot"><button class="btn" type="submit" data-save>Save hours</button></div>`;
}

function collectHours() {
  const out = { kitchen: { name: hours.kitchen.name, address: hours.kitchen.address, days: {} }, markets: [], notice: hoursForm.elements.notice.value };
  for (const row of hoursForm.querySelectorAll('[data-day]')) {
    const q = n => row.querySelector(`[name="${n}"]`);
    out.kitchen.days[row.dataset.day] = { open: q('open').checked, from: q('from').value, to: q('to').value };
  }
  for (const block of hoursForm.querySelectorAll('[data-market]')) {
    const q = n => block.querySelector(`[name="${n}"]`);
    out.markets.push({
      id: q('id').value || q('name').value,
      name: q('name').value, day: q('day').value, from: q('from').value, to: q('to').value,
      place: q('place').value, address: q('address').value, note: q('note').value, confirmed: q('confirmed').checked
    });
  }
  return out;
}

hoursForm.addEventListener('change', e => {
  const row = e.target.closest('[data-day]');
  if (row && e.target.name === 'open') row.classList.toggle('is-off', !e.target.checked);
});

hoursForm.addEventListener('click', e => {
  if (e.target.closest('[data-add-market]')) {
    hours = { ...collectHours(), updatedAt: hours.updatedAt };
    hours.markets.push({ id: '', name: '', day: 'sat', from: '09:00', to: '13:00', place: '', address: '', note: '', confirmed: false });
    renderHours();
    const blocks = hoursForm.querySelectorAll('[data-market]');
    blocks[blocks.length - 1].querySelector('[name="name"]').focus();
  }
  const rm = e.target.closest('[data-remove]');
  if (rm) {
    const name = rm.closest('[data-market]').querySelector('[name="name"]').value || 'this market';
    if (!confirm(`Remove ${name} from the website?`)) return;
    hours = { ...collectHours(), updatedAt: hours.updatedAt };
    hours.markets.splice(Number(rm.dataset.remove), 1);
    renderHours();
  }
});

hoursForm.addEventListener('submit', async e => {
  e.preventDefault();
  const payload = collectHours();
  for (const [d, v] of Object.entries(payload.kitchen.days)) {
    if (v.open && v.from >= v.to) return toast(`${DAY_NAMES[d]}: the closing time needs to be after the opening time.`, true);
  }
  if (payload.markets.some(m => !m.name.trim())) return toast('Each market needs a name.', true);
  const btn = hoursForm.querySelector('[data-save]');
  btn.disabled = true;
  try {
    hours = await api('/api/hours', payload);
    renderHours();
    toast("Hours saved. They're on the website now.");
  } catch (err) {
    if (err.message !== 'signed out') toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

/* ---------- Words ---------- */
function renderWords() {
  const groups = [
    ['Top of the page', ['heroSince', 'heroTitle', 'heroSub']],
    ['The story', ['storyTitle', 'storyDate', 'storyBody', 'signName', 'signRole']],
    ['The menu', ['menuKicker', 'menuTitle', 'menuIntro', 'menuFlag']],
    ['Further down', ['marketsTitle', 'igLine', 'footerNote']]
  ];
  wordsForm.innerHTML = groups.map(([title, keys]) => `<section class="card">
    <h2>${title}</h2>
    ${keys.map(k => COPY_FIELDS.find(f => f.key === k)).map(f => `<div class="field">
      <label for="w-${f.key}">${esc(f.label)}</label>
      ${f.hint ? `<p class="field-hint">${esc(f.hint)}</p>` : ''}
      ${f.type === 'line'
        ? `<input id="w-${f.key}" name="${f.key}" type="text" value="${esc(content.copy[f.key])}">`
        : `<textarea id="w-${f.key}" name="${f.key}" rows="${f.type === 'long' ? 9 : 3}">${esc(content.copy[f.key])}</textarea>`}
    </div>`).join('')}
  </section>`).join('') + '<div class="form-foot"><button class="btn" type="submit" data-save>Save words</button></div>';
}

wordsForm.addEventListener('submit', async e => {
  e.preventDefault();
  const copy = {};
  for (const f of COPY_FIELDS) copy[f.key] = wordsForm.elements[f.key].value;
  const btn = wordsForm.querySelector('[data-save]');
  btn.disabled = true;
  try {
    content = await api('/api/content', { ...content, copy });
    renderWords();
    toast("Words saved. They're on the website now.");
  } catch (err) {
    if (err.message !== 'signed out') toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

/* ---------- Photos ---------- */
const photoSlots = () => [
  ...PHOTO_SLOTS.map(s => ({ ref: s.key, label: s.label, p: content.photos[s.key] })),
  ...content.photos.goods.map((p, i) => ({ ref: `goods.${i}`, label: `Food photo ${i + 1}`, p }))
];

function renderPhotos() {
  photosForm.innerHTML = `<div class="ph-grid">${photoSlots().map(({ ref, label, p }) => `<div class="card ph-card" data-ref="${ref}" data-src="${esc(p.src)}">
    <div class="ph-img"><img src="${esc(p.src)}" alt=""></div>
    <div class="ph-body">
      <div class="ph-title"><strong>${esc(label)}</strong>
        <label class="file-btn">Replace<input type="file" accept="image/jpeg,image/png,image/webp" data-file></label>
      </div>
      <p class="ph-msg" role="status"></p>
      <label class="ph-field">Caption <span class="opt">(optional)</span><input type="text" name="caption" value="${esc(p.caption || '')}"></label>
      <label class="ph-field">Describe the photo <span class="opt">(for people who can't see it)</span><input type="text" name="alt" value="${esc(p.alt || '')}"></label>
    </div>
  </div>`).join('')}</div>
  <div class="form-foot"><button class="btn" type="submit" data-save>Save photos</button></div>`;
}

async function shrink(file) {
  const bitmap = await createImageBitmap(file);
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

photosForm.addEventListener('change', async e => {
  if (!e.target.matches('[data-file]') || !e.target.files[0]) return;
  const card = e.target.closest('[data-ref]');
  const msg = card.querySelector('.ph-msg');
  msg.textContent = 'Uploading\u2026';
  try {
    const res = await api('/api/upload', { type: 'image/jpeg', data: await shrink(e.target.files[0]) });
    card.dataset.src = res.src;
    card.querySelector('img').src = res.src;
    msg.textContent = 'Uploaded. Press "Save photos" to put it on the website.';
  } catch (err) {
    msg.textContent = err.message === 'signed out' ? '' : "That photo didn't work. Try a JPG or PNG.";
  }
  e.target.value = '';
});

photosForm.addEventListener('submit', async e => {
  e.preventDefault();
  const photos = { goods: [] };
  for (const el of photosForm.querySelectorAll('[data-ref]')) {
    const p = { src: el.dataset.src, caption: el.querySelector('[name="caption"]').value, alt: el.querySelector('[name="alt"]').value };
    const [key, i] = el.dataset.ref.split('.');
    if (key === 'goods') photos.goods[Number(i)] = p; else photos[key] = p;
  }
  const btn = photosForm.querySelector('[data-save]');
  btn.disabled = true;
  try {
    content = await api('/api/content', { ...content, photos });
    renderPhotos();
    toast("Photos saved. They're on the website now.");
  } catch (err) {
    if (err.message !== 'signed out') toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

/* ---------- Sign in ---------- */
async function openDashboard() {
  const [h] = await Promise.all([loadHours(), reloadContent(), loadOrders()]);
  hours = h;
  renderHours();
  renderWords();
  renderPhotos();
  loginWrap.hidden = true;
  dash.hidden = false;
  app.classList.add('signed-in');
  let start = 'today';
  try { start = sessionStorage.getItem('gv-dash-view') || 'today'; } catch {}
  view = start;
  show(start);
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (document.hidden || (view !== 'today' && view !== 'orders')) return;
    await loadOrders();
    rerenderOrderViews();
  }, 60000);
}

loginForm.addEventListener('submit', async e => {
  e.preventDefault();
  const err = loginForm.querySelector('[data-login-err]');
  const btn = loginForm.querySelector('button');
  err.textContent = '';
  btn.disabled = true;
  try {
    const pw = loginForm.querySelector('#pw').value;
    const r = await fetch('/api/owner-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    if (!r.ok) { err.textContent = 'That password did not work.'; return; }
    password = pw;
    sessionStorage.setItem(KEY, pw);
    await openDashboard();
  } catch {
    err.textContent = 'Could not reach the website. Try again.';
  } finally {
    btn.disabled = false;
  }
});

if (password) {
  fetch('/api/owner-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })
    .then(r => (r.ok ? openDashboard() : (sessionStorage.removeItem(KEY), (password = ''))));
}
